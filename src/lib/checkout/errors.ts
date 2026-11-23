export class CheckoutError extends Error {
  constructor(
    public readonly kind:
      | "not_available"
      | "price_changed"
      | "conflict"
      | "unauthorized"
      | "not_found"
      | "rate_limit",
  ) {
    super(kind);
  }
}
