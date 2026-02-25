export abstract class WalletPromoOrdersAdapter {
  /**
   * Used for conditions that cannot be proven inside wallet DB safely.
   * If unknown, return false (fail closed).
   */
  abstract isFirstOrder(customerId: string): Promise<boolean>;
}
