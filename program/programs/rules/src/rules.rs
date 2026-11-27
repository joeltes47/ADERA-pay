//! Who may do what, and when. No Solana dependencies, so plain `cargo test` can check it.

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Phase {
    Pending,
    Active,
    Disputed,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Buyer,
    Seller,
    Arbiter,
    Other,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Action {
    Accept,
    Cancel,
    SellerRefund,
    Confirm,
    /// The program must verify the delivery code BEFORE asking about this action.
    CodeRelease,
    OpenDispute,
    Resolve {
        pay_seller: bool,
    },
    RefundExpired,
    SplitStale,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Outcome {
    Activate,
    Dispute,
    PayBuyer,
    PaySeller,
    Split,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Denied {
    WrongRole,
    WrongPhase,
    TooLate,
    TooEarly,
}

#[derive(Clone, Copy, Debug)]
pub struct Deadlines {
    pub accept: i64,
    pub delivery: i64,
    pub dispute: i64,
}

pub fn decide(
    phase: Phase,
    action: Action,
    role: Role,
    d: Deadlines,
    now: i64,
) -> Result<Outcome, Denied> {
    use Phase::*;

    let role_ok = match action {
        Action::Accept | Action::SellerRefund => role == Role::Seller,
        Action::Cancel | Action::Confirm | Action::RefundExpired => role == Role::Buyer,
        Action::CodeRelease => true,
        Action::OpenDispute | Action::SplitStale => matches!(role, Role::Buyer | Role::Seller),
        Action::Resolve { .. } => role == Role::Arbiter,
    };
    if !role_ok {
        return Err(Denied::WrongRole);
    }

    let phase_ok = match action {
        Action::Accept | Action::Cancel => phase == Pending,
        Action::SellerRefund => true,
        Action::Confirm | Action::CodeRelease => matches!(phase, Active | Disputed),
        Action::OpenDispute | Action::RefundExpired => phase == Active,
        Action::Resolve { .. } | Action::SplitStale => phase == Disputed,
    };
    if !phase_ok {
        return Err(Denied::WrongPhase);
    }

    match action {
        Action::Accept if now > d.accept => Err(Denied::TooLate),
        Action::Accept => Ok(Outcome::Activate),
        Action::Cancel | Action::SellerRefund => Ok(Outcome::PayBuyer),
        Action::Confirm | Action::CodeRelease => Ok(Outcome::PaySeller),
        Action::OpenDispute if now > d.delivery => Err(Denied::TooLate),
        Action::OpenDispute => Ok(Outcome::Dispute),
        Action::Resolve { .. } if now > d.dispute => Err(Denied::TooLate),
        Action::Resolve { pay_seller: true } => Ok(Outcome::PaySeller),
        Action::Resolve { pay_seller: false } => Ok(Outcome::PayBuyer),
        Action::RefundExpired if now <= d.delivery => Err(Denied::TooEarly),
        Action::RefundExpired => Ok(Outcome::PayBuyer),
        Action::SplitStale if now <= d.dispute => Err(Denied::TooEarly),
        Action::SplitStale => Ok(Outcome::Split),
    }
}

/// Returns (to_buyer, to_seller) for a vault holding `total`.
pub fn shares(outcome: Outcome, total: u64) -> (u64, u64) {
    match outcome {
        Outcome::PayBuyer => (total, 0),
        Outcome::PaySeller => (0, total),
        Outcome::Split => (total - total / 2, total / 2),
        Outcome::Activate | Outcome::Dispute => (0, 0),
    }
}