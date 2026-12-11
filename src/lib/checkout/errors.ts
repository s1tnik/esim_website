export class CheckoutError extends Error {
  constructor(
    public readonly kind:
      | "not_available"
      | "price_changed" | "promotion_invalid"
      | "conflict"
      | "unauthorized" | "email_unverified"
      | "not_found"
      | "rate_limit",
  ) {
    super(kind);
  }
}
