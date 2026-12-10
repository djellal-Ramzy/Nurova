'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { CartView, CheckoutQuote, CommuneOption, DeliveryOptionsResponse, PlacedOrderResponse, PlaceOrderRequest, WilayaOption } from '@nuvora/contracts';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Button, buttonVariants } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { checkoutAttribution } from '@/features/attribution/touches';
import { getCart } from '@/features/cart/cart-client';
import { setCart, useCart } from '@/features/cart/cart-store';
import { canCheckout } from '@/features/cart/checkout-gate';
import { FormMessage } from '@/features/customer-auth/components/customer-auth-shell';
import { localizePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/i18n-provider';
import { errorMessage } from '@/lib/error-message';
import { ApiError } from '@/services/api/api-error';
import { getCommunes, getDeliveryOptions, getWilayas, placeOrder, requestQuote } from '../checkout-client';
import {
  checkoutFailureOf,
  createCheckoutSchema,
  discountLostMessage,
  EMPTY_CHECKOUT,
  fieldMessage,
  isFormField,
  orderBodyOf,
  outOfStockMessage,
  QUOTE_MIN_AGE_MS,
  shippingChoiceOf,
  sourceOf,
  withCommune,
  withWilaya,
  type BuyNow,
  type CheckoutValues,
  type SummaryItem,
} from '../model';
import { CouponField } from './coupon-field';
import { DeliveryFields, SELECT_CLASS } from './delivery-fields';
import { OrderSummary } from './order-summary';

type CheckoutScreenProps = {
  buyNow: BuyNow | null;
  /** Buy Now: the product line as the server rendered it; null when it cannot be bought. */
  buyNowItem: SummaryItem | null;
};

type QuoteState = { quote: CheckoutQuote; receivedAt: number };
type Keyed<T> = { key: string; value: T };

const placeName = (place: { nameFr: string; nameAr: string }, locale: Locale): string => (locale === 'ar' ? place.nameAr : place.nameFr);

const itemsOfCart = (cart: CartView): SummaryItem[] =>
  cart.lines.map((line) => ({
    variantId: line.variantId,
    title: line.title,
    detail: line.options.length > 0 ? line.options.map((option) => `${option.name}: ${option.value}`).join(' · ') : null,
    contentLocale: line.contentLocale,
  }));

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Hands the placed order to the web server, which keeps its access token in
 * an httpOnly cookie and redirects to the confirmation page. A real form
 * post: the token never sits in a URL or in browser storage.
 */
const completeOrder = (locale: Locale, placed: PlacedOrderResponse): void => {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = localizePath(locale, '/checkout/complete');
  const fields = { orderNumber: placed.orderNumber, accessToken: placed.accessToken ?? '', nextStep: placed.nextStep, duplicate: String(placed.duplicate) };
  Object.entries(fields).forEach(([name, value]) => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  });
  document.body.append(form);
  form.submit();
};

/** The checkout form: contact, address, delivery, live server quote, place order (cash on delivery). */
export const CheckoutScreen = ({ buyNow, buyNowItem }: CheckoutScreenProps): ReactNode => {
  const { locale, t } = useI18n();
  const copy = t.checkout;
  const cart = useCart();
  const schema = useMemo(() => createCheckoutSchema(t), [t]);
  const form = useForm<CheckoutValues, unknown, ReturnType<typeof schema.parse>>({ resolver: zodResolver(schema), defaultValues: EMPTY_CHECKOUT, mode: 'onTouched' });
  const values = useWatch({ control: form.control }) as CheckoutValues;

  const [wilayas, setWilayas] = useState<WilayaOption[]>([]);
  // Each answer is kept with the request it answers: a stale one is simply not shown, and "loading" is "no answer for this request yet".
  const [communesResult, setCommunesResult] = useState<Keyed<CommuneOption[]> | null>(null);
  const [optionsResult, setOptionsResult] = useState<Keyed<DeliveryOptionsResponse | null> | null>(null);
  const [quoteResult, setQuoteResult] = useState<Keyed<QuoteState | null> | null>(null);
  const [quoteRound, setQuoteRound] = useState(0);
  /** The discount code sent with every quote and with the order; "" for none. */
  const [couponCode, setCouponCode] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  /** One key per attempt: kept for a retry of the same order after a lost answer, renewed after any answer or any change. */
  const attempt = useRef<{ key: string; body: string } | null>(null);

  const source = useMemo(() => sourceOf(buyNow), [buyNow]);
  const items = useMemo<SummaryItem[]>(() => {
    if (buyNow) return buyNowItem ? [buyNowItem] : [];
    return cart ? itemsOfCart(cart) : [];
  }, [buyNow, buyNowItem, cart]);
  const quantities = useMemo<Record<string, number>>(
    () => (buyNow ? { [buyNow.variantId]: buyNow.quantity } : Object.fromEntries((cart?.lines ?? []).map((line) => [line.variantId, line.quantity]))),
    [buyNow, cart],
  );

  const communes = communesResult?.key === values.wilayaId ? communesResult.value : [];
  const destinationKey = values.wilayaId && values.communeId ? `${values.wilayaId}:${values.communeId}` : null;
  const options = destinationKey && optionsResult?.key === destinationKey ? optionsResult.value : null;
  const optionsLoading = destinationKey !== null && optionsResult?.key !== destinationKey;
  const choice = shippingChoiceOf(options, values);
  const quoteKey = choice && items.length > 0 ? `${JSON.stringify(choice)}|${destinationKey ?? ''}|${couponCode}|${quoteRound}` : null;
  const quoteState = quoteKey && quoteResult?.key === quoteKey ? quoteResult.value : null;
  const quoteLoading = quoteKey !== null && quoteResult?.key !== quoteKey;

  useEffect(() => {
    let live = true;
    const load = async (): Promise<void> => {
      try {
        const [loaded, current] = await Promise.all([getWilayas(), buyNow ? Promise.resolve(null) : getCart(locale)]);
        if (!live) return;
        setWilayas(loaded);
        if (current) setCart(current);
      } catch (error: unknown) {
        if (live) setFailure(errorMessage(error, t.errors));
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [buyNow, locale, t.errors]);

  useEffect(() => {
    const wilayaId = values.wilayaId;
    if (!wilayaId) return undefined;
    let live = true;
    const load = async (): Promise<void> => {
      try {
        const loaded = await getCommunes(Number(wilayaId));
        if (live) setCommunesResult({ key: wilayaId, value: loaded });
      } catch (error: unknown) {
        if (live) setFailure(errorMessage(error, t.errors));
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [values.wilayaId, t.errors]);

  useEffect(() => {
    if (!destinationKey) return undefined;
    let live = true;
    const load = async (): Promise<void> => {
      try {
        const loaded = await getDeliveryOptions({ wilayaId: Number(values.wilayaId), communeId: Number(values.communeId) }, buyNow ? null : (cart?.subtotal ?? null));
        if (!live) return;
        setOptionsResult({ key: destinationKey, value: loaded });
        // A single way to deliver needs no click.
        const modes = new Set(loaded.options.map((option) => option.deliveryMode));
        if (loaded.available && modes.size === 1) form.setValue('deliveryMode', loaded.options[0].deliveryMode);
      } catch (error: unknown) {
        if (!live) return;
        setOptionsResult({ key: destinationKey, value: null });
        setFailure(errorMessage(error, t.errors));
      }
    };
    void load();
    return () => {
      live = false;
    };
    // The cart subtotal only refines free-shipping hints; re-reading options on every cart change is not needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinationKey, buyNow, form, t.errors]);

  useEffect(() => {
    if (!quoteKey || !choice) return undefined;
    let live = true;
    const load = async (): Promise<void> => {
      try {
        const quote = await requestQuote({ source, locale, destination: { wilayaId: Number(values.wilayaId), communeId: Number(values.communeId) }, shipping: choice, ...(couponCode ? { couponCode } : {}) });
        if (live) setQuoteResult({ key: quoteKey, value: { quote, receivedAt: Date.now() } });
      } catch (error: unknown) {
        if (!live) return;
        setQuoteResult({ key: quoteKey, value: null });
        const known = checkoutFailureOf(error);
        setFailure(known.kind === 'code' ? copy.errors.codes[known.code] : errorMessage(error, t.errors));
      }
    };
    void load();
    return () => {
      live = false;
    };
    // quoteKey stands for the choice, destination, code and round (`choice` is a new object on every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteKey, source, locale]);

  const markIncompleteChoice = (): void => {
    if (!values.deliveryMode) form.setError('deliveryMode', { message: copy.errors.chooseMode });
    else if (options?.customerSelectsProvider && !values.connectionId) form.setError('connectionId', { message: copy.errors.chooseProvider });
    else form.setError('stopDeskId', { message: copy.errors.chooseStopDesk });
  };

  const handleRefusal = (error: unknown): void => {
    const known = checkoutFailureOf(error);
    if (known.kind === 'price_changed' || (known.kind === 'code' && known.code === 'quote_expired')) {
      // A fresh quote follows; a lost discount says which rule took it away.
      setFailure(known.kind === 'price_changed' ? discountLostMessage(copy, known.reason) : copy.errors.codes.quote_expired);
      setQuoteRound((round) => round + 1);
      return;
    }
    if (known.kind === 'out_of_stock') {
      setFailure(outOfStockMessage(copy, items, known.variantId));
      return;
    }
    if (known.kind === 'fields') {
      Object.keys(known.fields).filter(isFormField).forEach((field) => form.setError(field, { message: fieldMessage(t, field) }));
      return;
    }
    setFailure(known.kind === 'code' ? copy.errors.codes[known.code] : errorMessage(error, t.errors));
  };

  const placeWith = async (parsed: ReturnType<typeof schema.parse>): Promise<void> => {
    setFailure(null);
    if (!choice) {
      markIncompleteChoice();
      return;
    }
    if (!quoteState || quoteLoading) return;
    setPlacing(true);
    try {
      const age = Date.now() - quoteState.receivedAt;
      if (age < QUOTE_MIN_AGE_MS) await wait(QUOTE_MIN_AGE_MS - age);
      const body: PlaceOrderRequest = {
        ...orderBodyOf({
          source,
          locale,
          customer: { fullName: parsed.fullName, phone: parsed.phone, ...(parsed.phoneAlt ? { phoneAlt: parsed.phoneAlt } : {}) },
          destination: { wilayaId: Number(parsed.wilayaId), communeId: Number(parsed.communeId), ...(parsed.addressLine ? { addressLine: parsed.addressLine } : {}) },
          shipping: choice,
          note: parsed.note,
          website: parsed.website,
          quote: quoteState.quote,
          couponCode,
        }),
        // Where the visitor came from (noted by the proxy) and their ads consent, if they gave an answer.
        ...checkoutAttribution(document.cookie),
      };
      const fingerprint = JSON.stringify(body);
      if (attempt.current?.body !== fingerprint) attempt.current = { key: crypto.randomUUID(), body: fingerprint };
      const placed = await placeOrder(body, attempt.current.key);
      completeOrder(locale, placed);
    } catch (error: unknown) {
      // No answer: the same key retries this attempt safely. Any answer ends the attempt.
      if (!(error instanceof ApiError && error.isNetworkError)) attempt.current = null;
      handleRefusal(error);
      setPlacing(false);
    }
  };

  const blocked = blockedState({ buyNow, buyNowItem, cart, locale, t });
  if (blocked) return blocked;

  const unavailable = options !== null && !options.available;

  return (
    <form onSubmit={(event) => void form.handleSubmit(placeWith)(event)} noValidate className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex flex-col gap-8">
        <FieldSet>
          <FieldLegend>{copy.contact.title}</FieldLegend>
          <FieldGroup>
            <TextField control={form.control} name="fullName" label={copy.contact.fullName} autoComplete="name" />
            <TextField control={form.control} name="phone" label={copy.contact.phone} hint={copy.contact.phoneHint} autoComplete="tel" type="tel" inputMode="tel" />
            <TextField control={form.control} name="phoneAlt" label={copy.contact.phoneAlt} autoComplete="tel" type="tel" inputMode="tel" />
          </FieldGroup>
        </FieldSet>

        <FieldSet>
          <FieldLegend>{copy.address.title}</FieldLegend>
          <FieldGroup>
            <Controller
              name="wilayaId"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="checkout-wilaya">{copy.address.wilaya}</FieldLabel>
                  <select
                    id="checkout-wilaya"
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={(event) => form.reset(withWilaya(form.getValues(), event.target.value), { keepErrors: false, keepTouched: true })}
                    aria-invalid={fieldState.invalid}
                    autoComplete="address-level1"
                    className={SELECT_CLASS}
                  >
                    <option value="">{copy.address.choose}</option>
                    {wilayas.map((wilaya) => (
                      <option key={wilaya.id} value={String(wilaya.id)}>
                        {wilaya.code} — {placeName(wilaya, locale)}
                      </option>
                    ))}
                  </select>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="communeId"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="checkout-commune">{copy.address.commune}</FieldLabel>
                  <select
                    id="checkout-commune"
                    value={field.value}
                    onBlur={field.onBlur}
                    onChange={(event) => form.reset(withCommune(form.getValues(), event.target.value), { keepErrors: false, keepTouched: true })}
                    disabled={!values.wilayaId}
                    aria-invalid={fieldState.invalid}
                    autoComplete="address-level2"
                    className={SELECT_CLASS}
                  >
                    <option value="">{values.wilayaId ? copy.address.choose : copy.address.chooseWilayaFirst}</option>
                    {communes.map((commune) => (
                      <option key={commune.id} value={String(commune.id)}>
                        {placeName(commune, locale)}
                      </option>
                    ))}
                  </select>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <TextField control={form.control} name="addressLine" label={copy.address.addressLine} autoComplete="street-address" />
            {/* Kept inside the group: Chromium leaves a flex fieldset's content at height 0 when its own children come and go. */}
            <div aria-live="polite" className="empty:hidden">
              {optionsLoading ? <p className="text-sm text-muted-foreground">{copy.address.loadingOptions}</p> : null}
              {unavailable ? <FormMessage tone="error">{copy.address.unavailable}</FormMessage> : null}
            </div>
          </FieldGroup>
        </FieldSet>

        <DeliveryFields control={form.control} setValue={form.setValue} options={options} values={values} />

        <Controller
          name="note"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="checkout-note">{copy.note}</FieldLabel>
              <Textarea {...field} id="checkout-note" rows={3} aria-invalid={fieldState.invalid} />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />

        {/* Honeypot: off-screen and skipped by keyboards and screen readers; bots fill it. */}
        <div aria-hidden className="absolute -start-[9999px] size-px overflow-hidden">
          <label htmlFor="checkout-website">{copy.website}</label>
          <input {...form.register('website')} id="checkout-website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
      </div>

      <OrderSummary
        items={items}
        quantities={quantities}
        quote={quoteState?.quote ?? null}
        updating={quoteLoading}
        coupon={<CouponField applied={couponCode} result={quoteState?.quote.coupon ?? null} onApply={setCouponCode} onRemove={() => setCouponCode('')} />}
      >
        {failure ? <FormMessage tone="error">{failure}</FormMessage> : null}
        <Button type="submit" size="lg" disabled={placing || quoteLoading || unavailable}>
          {placing ? <Spinner data-icon="inline-start" /> : null}
          {placing ? copy.placing : copy.place}
        </Button>
        <p className="text-xs text-muted-foreground">{copy.lead}</p>
      </OrderSummary>
    </form>
  );
};

type BlockedArgs = { buyNow: BuyNow | null; buyNowItem: SummaryItem | null; cart: CartView | null; locale: Locale; t: Dictionary };

/** What replaces the form when there is nothing that can be ordered. */
const blockedState = ({ buyNow, buyNowItem, cart, locale, t }: BlockedArgs): ReactNode => {
  const copy = t.checkout;
  const back = (label: string, path: string): ReactNode => (
    <Link href={localizePath(locale, path)} className={buttonVariants({ variant: 'outline' })}>{label}</Link>
  );
  if (buyNow) {
    return buyNowItem ? null : (
      <div className="flex flex-col items-start gap-4 py-10">
        <p className="text-muted-foreground">{copy.productUnavailable}</p>
        {back(copy.continueShopping, '/shop')}
      </div>
    );
  }
  if (!cart) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }
  if (cart.lines.length === 0) {
    return (
      <div className="flex flex-col items-start gap-4 py-10">
        <p className="text-muted-foreground">{copy.emptyCart}</p>
        {back(copy.continueShopping, '/shop')}
      </div>
    );
  }
  if (!canCheckout(cart)) {
    return (
      <div className="flex flex-col items-start gap-4 py-10">
        <p role="alert" className="text-destructive">{copy.cartIssues}</p>
        {back(copy.backToCart, '/cart')}
      </div>
    );
  }
  return null;
};

type TextFieldProps = {
  control: ReturnType<typeof useForm<CheckoutValues>>['control'];
  name: 'fullName' | 'phone' | 'phoneAlt' | 'addressLine';
  label: string;
  hint?: string;
  autoComplete: string;
  type?: 'text' | 'tel';
  inputMode?: 'text' | 'tel';
};

const TextField = ({ control, name, label, hint, autoComplete, type = 'text', inputMode = 'text' }: TextFieldProps): ReactNode => (
  <Controller
    name={name}
    control={control}
    render={({ field, fieldState }) => (
      <Field data-invalid={fieldState.invalid}>
        <FieldLabel htmlFor={`checkout-${name}`}>{label}</FieldLabel>
        <Input {...field} id={`checkout-${name}`} type={type} inputMode={inputMode} autoComplete={autoComplete} dir={type === 'tel' ? 'ltr' : undefined} aria-invalid={fieldState.invalid} />
        {hint ? <FieldDescription>{hint}</FieldDescription> : null}
        <FieldError errors={[fieldState.error]} />
      </Field>
    )}
  />
);
