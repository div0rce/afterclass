// Stripe's side of a shop's invoice, held in memory for tests (docs/SPONSORS.md §12). A fake of the
// whole StripeClient extends this, so a test that is not about invoices still has the methods.
import { StripeError, type PlanCheckoutInput, type SponsorInvoiceInput, type StripeInvoice, type StripeSubscription } from '../platform/stripe.js';

export class FakeInvoices {
  readonly customers = new Map<string, { ref: string; name: string; email: string }>();
  readonly invoices = new Map<string, StripeInvoice>();
  readonly made: SponsorInvoiceInput[] = [];
  /** True: every invoice call fails as an outage would. */
  invoicesDown = false;
  /** True: the next createInvoice makes the draft, reports it, then fails before it is sent. */
  failAfterDraft = false;
  /** Runs once while the next draft is being made, before its id is reported: what another request did meanwhile. */
  whileDrafting: (() => Promise<void>) | null = null;

  async createCustomer(input: { ref: string; name: string; email: string }): Promise<{ id: string }> {
    if (this.invoicesDown) throw new StripeError(500);
    const id = `cus_shop_${this.customers.size + 1}`;
    this.customers.set(id, input);
    return { id };
  }
  async updateCustomer(id: string, input: { name: string; email: string }): Promise<void> {
    if (this.invoicesDown) throw new StripeError(500);
    const had = this.customers.get(id);
    if (had) this.customers.set(id, { ...had, ...input });
  }
  async createInvoice(input: SponsorInvoiceInput): Promise<StripeInvoice> {
    if (this.invoicesDown) throw new StripeError(500);
    this.made.push(input);
    const id = input.stripeInvoiceId ?? `in_test_${this.invoices.size + 1}`;
    if (!this.invoices.has(id)) {
      this.invoices.set(id, { id, status: 'draft', ref: input.ref, paidAt: null, hostedUrl: null, totalCents: 0 });
      const meanwhile = this.whileDrafting;
      this.whileDrafting = null;
      await meanwhile?.();
      await input.onCreated?.(id);
    }
    if (this.failAfterDraft) {
      this.failAfterDraft = false;
      throw new StripeError(500);
    }
    const open: StripeInvoice = { id, status: 'open', ref: input.ref, paidAt: null, hostedUrl: `https://invoice.stripe.com/i/${id}`, totalCents: input.amountCents };
    this.invoices.set(id, open);
    return open;
  }
  async getInvoice(id: string): Promise<StripeInvoice | null> {
    if (this.invoicesDown) throw new StripeError(500);
    return this.invoices.get(id) ?? null;
  }
  async cancelInvoice(id: string): Promise<StripeInvoice | null> {
    if (this.invoicesDown) throw new StripeError(500);
    const had = this.invoices.get(id);
    if (!had) return null;
    if (had.status === 'draft') {
      this.invoices.delete(id);
      return { ...had, status: 'void' };
    }
    if (had.status === 'open' || had.status === 'uncollectible') this.invoices.set(id, { ...had, status: 'void' });
    return this.invoices.get(id) ?? null;
  }
  // ---- A shop's plan (docs/SPONSORS.md §14): Stripe's side of the subscription. ----
  readonly planCheckouts: PlanCheckoutInput[] = [];
  readonly planSubs = new Map<string, StripeSubscription>();
  /** True: every plan call fails as an outage would. */
  plansDown = false;

  async createPlanCheckout(input: PlanCheckoutInput): Promise<{ url: string }> {
    if (this.plansDown) throw new StripeError(500);
    this.planCheckouts.push(input);
    return { url: `https://checkout.stripe.com/c/pay/cs_test_plan_${this.planCheckouts.length}` };
  }
  #change(id: string, over: Partial<StripeSubscription>): StripeSubscription | null {
    if (this.plansDown) throw new StripeError(500);
    const had = this.planSubs.get(id);
    if (!had) return null;
    const next = { ...had, ...over };
    this.planSubs.set(id, next);
    return next;
  }
  async pauseSubscription(id: string, until: Date): Promise<StripeSubscription | null> { return this.#change(id, { pausedUntil: until }); }
  async resumeSubscription(id: string): Promise<StripeSubscription | null> { return this.#change(id, { pausedUntil: null }); }
  async setCancelAtPeriodEnd(id: string, cancel: boolean): Promise<StripeSubscription | null> { return this.#change(id, { cancelAtPeriodEnd: cancel }); }
  /** What the shop's card did on Stripe's page, or what Stripe did since. */
  planSub(id: string, over: Partial<StripeSubscription> & { planId: string | null }): StripeSubscription {
    const had = this.planSubs.get(id);
    const next: StripeSubscription = {
      id, customerId: 'cus_shop_1', status: 'active', currentPeriodStart: new Date(0), currentPeriodEnd: new Date(0), cancelAtPeriodEnd: false,
      amountCents: 4900, currency: 'usd', userId: null, latestInvoicePaid: true, pausedUntil: null, interval: null, ...had, ...over,
    };
    this.planSubs.set(id, next);
    return next;
  }

  /** The shop paid on Stripe's page. */
  pay(id: string, at: Date): void {
    const had = this.invoices.get(id);
    if (had) this.invoices.set(id, { ...had, status: 'paid', paidAt: at });
  }
}
