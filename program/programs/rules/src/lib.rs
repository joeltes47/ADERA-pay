//! Adera Pay: non-custodial USDC escrow for social commerce.
//! make_offer -> accept_order -> release (buyer signature or delivery code),
//! with cancel, refund, dispute and timeout paths.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::hash::hashv;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer};

mod rules;
use rules::{Action, Deadlines, Denied, Outcome, Phase, Role};

// Solana Playground fills this in when you build.
declare_id!("8GzEXXpQXoZz1WnhqNkkWN9y8yTSifCcrfgmfSPUvwHD");

/// Circle's devnet USDC. Fixed so a buyer cannot lock a fake token that looks like USDC.
pub const USDC_MINT: Pubkey =
    anchor_lang::solana_program::pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

pub const MIN_WINDOW: i64 = 60; // short enough to demo timeouts
pub const MAX_WINDOW: i64 = 30 * 24 * 60 * 60;
pub const DISPUTE_WINDOW: i64 = 7 * 24 * 60 * 60;

#[program]
pub mod adera_pay {
    use super::*;

    /// Buyer creates an order and locks USDC in a vault owned by the order PDA.
    /// `code_hash` = sha256(order address || 32 random bytes kept by the buyer).
    pub fn make_offer(
        ctx: Context<MakeOffer>,
        order_id: u64,
        amount: u64,
        item_hash: [u8; 32],
        code_hash: [u8; 32],
        accept_secs: i64,
        delivery_secs: i64,
    ) -> Result<()> {
        require!(amount > 0, EscrowError::ZeroAmount);
        let window = MIN_WINDOW..=MAX_WINDOW;
        require!(
            window.contains(&accept_secs) && window.contains(&delivery_secs),
            EscrowError::BadWindow
        );
        let buyer = ctx.accounts.buyer.key();
        let seller = ctx.accounts.seller.key();
        let arbiter = ctx.accounts.arbiter.key();
        require!(
            buyer != seller && arbiter != buyer && arbiter != seller,
            EscrowError::PartiesMustDiffer
        );

        let now = Clock::get()?.unix_timestamp;
        ctx.accounts.order.set_inner(Order {
            buyer,
            seller,
            arbiter,
            order_id,
            amount,
            item_hash,
            code_hash,
            status: Status::Pending,
            accept_deadline: now + accept_secs,
            delivery_secs,
            delivery_deadline: 0,
            dispute_deadline: 0,
            bump: ctx.bumps.order,
        });

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.buyer_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.buyer.to_account_info(),
                },
            ),
            amount,
        )?;

        emit!(OrderChanged {
            order: ctx.accounts.order.key(),
            change: Change::Offered
        });
        Ok(())
    }

    /// Seller accepts. The expected_* values pin what the seller saw, so a buyer cannot
    /// cancel and re-create the same order with worse terms just before this lands.
    pub fn accept_order(
        ctx: Context<Update>,
        expected_amount: u64,
        expected_delivery_secs: i64,
        expected_item_hash: [u8; 32],
        expected_arbiter: Pubkey,
    ) -> Result<()> {
        let key = ctx.accounts.order.key();
        let actor = ctx.accounts.actor.key();
        let order = &mut ctx.accounts.order;
        require!(
            order.amount == expected_amount
                && order.delivery_secs == expected_delivery_secs
                && order.item_hash == expected_item_hash
                && order.arbiter == expected_arbiter,
            EscrowError::TermsChanged
        );
        let now = Clock::get()?.unix_timestamp;
        order.check(Action::Accept, actor, now)?;
        order.status = Status::Active;
        order.delivery_deadline = now + order.delivery_secs;
        emit!(OrderChanged {
            order: key,
            change: Change::Accepted
        });
        Ok(())
    }

    /// Buyer or seller freezes the timeout refund and asks the arbiter to decide.
    pub fn open_dispute(ctx: Context<Update>) -> Result<()> {
        let key = ctx.accounts.order.key();
        let actor = ctx.accounts.actor.key();
        let order = &mut ctx.accounts.order;
        let now = Clock::get()?.unix_timestamp;
        order.check(Action::OpenDispute, actor, now)?;
        order.status = Status::Disputed;
        order.dispute_deadline = now + DISPUTE_WINDOW;
        emit!(OrderChanged {
            order: key,
            change: Change::Disputed
        });
        Ok(())
    }

    /// Buyer takes back an offer the seller has not accepted yet.
    pub fn cancel_offer(ctx: Context<Settle>) -> Result<()> {
        settle(ctx, Action::Cancel)
    }

    /// Seller declines, or gives the money back (out of stock, return).
    pub fn seller_refund(ctx: Context<Settle>) -> Result<()> {
        settle(ctx, Action::SellerRefund)
    }

    /// Buyer signs to release the money.
    pub fn confirm_delivery(ctx: Context<Settle>) -> Result<()> {
        settle(ctx, Action::Confirm)
    }

    /// Anyone (usually the rider) submits the code from the buyer's QR.
    /// Money can only go to the seller, so copying the code gains an attacker nothing.
    pub fn release_with_code(ctx: Context<Settle>, code: [u8; 32]) -> Result<()> {
        let key = ctx.accounts.order.key();
        require!(
            hashv(&[key.as_ref(), &code]).to_bytes() == ctx.accounts.order.code_hash,
            EscrowError::WrongCode
        );
        settle(ctx, Action::CodeRelease)
    }

    /// The arbiter picks a winner. They cannot send the money anywhere else.
    pub fn resolve_dispute(ctx: Context<Settle>, pay_seller: bool) -> Result<()> {
        settle(ctx, Action::Resolve { pay_seller })
    }

    /// No delivery and no dispute before the deadline: buyer takes the money back.
    pub fn refund_expired(ctx: Context<Settle>) -> Result<()> {
        settle(ctx, Action::RefundExpired)
    }

    /// The arbiter never answered: split 50/50 so funds are not stuck forever.
    pub fn split_stale_dispute(ctx: Context<Settle>) -> Result<()> {
        settle(ctx, Action::SplitStale)
    }
}

/// Checks the rules, pays out the whole vault, then closes the vault and the order.
fn settle(ctx: Context<Settle>, action: Action) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let outcome = ctx
        .accounts
        .order
        .check(action, ctx.accounts.actor.key(), now)?;
    // The vault balance, not order.amount: stray tokens sent to it must not block closing.
    let (to_buyer, to_seller) = rules::shares(outcome, ctx.accounts.vault.amount);

    let a = &ctx.accounts;
    let id = a.order.order_id.to_le_bytes();
    let bump = [a.order.bump];
    let seeds: &[&[u8]] = &[
        b"order",
        a.order.buyer.as_ref(),
        a.order.seller.as_ref(),
        &id,
        &bump,
    ];
    let signer = &[seeds];

    for (destination, amount) in [(&a.buyer_token, to_buyer), (&a.seller_token, to_seller)] {
        if amount > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    a.token_program.to_account_info(),
                    Transfer {
                        from: a.vault.to_account_info(),
                        to: destination.to_account_info(),
                        authority: a.order.to_account_info(),
                    },
                    signer,
                ),
                amount,
            )?;
        }
    }

    token::close_account(CpiContext::new_with_signer(
        a.token_program.to_account_info(),
        CloseAccount {
            account: a.vault.to_account_info(),
            destination: a.buyer.to_account_info(),
            authority: a.order.to_account_info(),
        },
        signer,
    ))?;

    let change = match outcome {
        Outcome::PayBuyer => Change::Refunded,
        Outcome::PaySeller => Change::Released,
        _ => Change::Split,
    };
    emit!(OrderChanged {
        order: a.order.key(),
        change
    });
    Ok(())
}

#[derive(Accounts)]
#[instruction(order_id: u64)]
pub struct MakeOffer<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    /// CHECK: only its address is stored; they must sign accept_order.
    pub seller: UncheckedAccount<'info>,
    /// CHECK: only its address is stored; they must sign resolve_dispute.
    pub arbiter: UncheckedAccount<'info>,
    #[account(address = USDC_MINT)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = buyer,
        space = 8 + Order::INIT_SPACE,
        seeds = [b"order", buyer.key().as_ref(), seller.key().as_ref(), &order_id.to_le_bytes()],
        bump
    )]
    pub order: Box<Account<'info, Order>>,
    #[account(
        init,
        payer = buyer,
        seeds = [b"vault", order.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = order
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = buyer)]
    pub buyer_token: Box<Account<'info, TokenAccount>>,
    /// Must already exist so a later payout cannot fail (the client creates it if missing).
    #[account(associated_token::mint = mint, associated_token::authority = seller)]
    pub seller_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Update<'info> {
    pub actor: Signer<'info>,
    #[account(
        mut,
        seeds = [b"order", order.buyer.as_ref(), order.seller.as_ref(), &order.order_id.to_le_bytes()],
        bump = order.bump
    )]
    pub order: Account<'info, Order>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    pub actor: Signer<'info>,
    #[account(
        mut,
        seeds = [b"order", order.buyer.as_ref(), order.seller.as_ref(), &order.order_id.to_le_bytes()],
        bump = order.bump,
        has_one = buyer,
        close = buyer
    )]
    pub order: Box<Account<'info, Order>>,
    /// CHECK: matched against order.buyer; receives the rent they paid.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,
    #[account(address = USDC_MINT)]
    pub mint: Box<Account<'info, Mint>>,
    #[account(
        mut,
        seeds = [b"vault", order.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = order
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = order.buyer)]
    pub buyer_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = order.seller)]
    pub seller_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[account]
#[derive(InitSpace)]
pub struct Order {
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub arbiter: Pubkey,
    pub order_id: u64,
    pub amount: u64,
    pub item_hash: [u8; 32],
    pub code_hash: [u8; 32],
    pub status: Status,
    pub accept_deadline: i64,
    pub delivery_secs: i64,
    pub delivery_deadline: i64,
    pub dispute_deadline: i64,
    pub bump: u8,
}

impl Order {
    fn check(&self, action: Action, actor: Pubkey, now: i64) -> Result<Outcome> {
        let role = if actor == self.buyer {
            Role::Buyer
        } else if actor == self.seller {
            Role::Seller
        } else if actor == self.arbiter {
            Role::Arbiter
        } else {
            Role::Other
        };
        let phase = match self.status {
            Status::Pending => Phase::Pending,
            Status::Active => Phase::Active,
            Status::Disputed => Phase::Disputed,
        };
        let deadlines = Deadlines {
            accept: self.accept_deadline,
            delivery: self.delivery_deadline,
            dispute: self.dispute_deadline,
        };
        rules::decide(phase, action, role, deadlines, now).map_err(|denied| match denied {
            Denied::WrongRole => error!(EscrowError::WrongRole),
            Denied::WrongPhase => error!(EscrowError::WrongPhase),
            Denied::TooLate => error!(EscrowError::TooLate),
            Denied::TooEarly => error!(EscrowError::TooEarly),
        })
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Status {
    Pending,
    Active,
    Disputed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub enum Change {
    Offered,
    Accepted,
    Disputed,
    Released,
    Refunded,
    Split,
}

#[event]
pub struct OrderChanged {
    pub order: Pubkey,
    pub change: Change,
}

#[error_code]
pub enum EscrowError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Time window must be between 60 seconds and 30 days")]
    BadWindow,
    #[msg("Buyer, seller and arbiter must be three different wallets")]
    PartiesMustDiffer,
    #[msg("Order terms differ from what the seller expected")]
    TermsChanged,
    #[msg("This wallet is not allowed to do that")]
    WrongRole,
    #[msg("Not allowed in the order's current status")]
    WrongPhase,
    #[msg("The deadline has passed")]
    TooLate,
    #[msg("The deadline has not passed yet")]
    TooEarly,
    #[msg("Wrong delivery code")]
    WrongCode,
}