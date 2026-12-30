"use client";

import Script from "next/script";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type FormEvent } from "react";
import type { CashfreeCheckoutSource, CashfreeEnvironment } from "@/lib/cashfree-core";
import type { ShiprocketDeliveryOption, ShiprocketDeliverySpeed, ShiprocketRate } from "@/lib/shiprocket";
import type { AddressSuggestion } from "@/lib/geoapify-address";
import { CheckoutAddressField } from "@/components/CheckoutAddressField";

type DeliveryOption = { handle: string; title: string; description: string | null; amount: string; currencyCode: string };
type DeliveryGroup = { id: string; options: DeliveryOption[] };
type DeliverySelection = { deliveryGroupId: string; deliveryOptionHandle: string };
type Buyer = { firstName: string; lastName: string; email: string; phone: string };
type Address = { address1: string; address2: string; city: string; province: string; zip: string };
type Quote = { amount: string; currencyCode: string } & (
  | { carrier: ShiprocketRate; deliverySpeed: ShiprocketDeliverySpeed; deliveryQuoteToken: string }
  | { carrier?: undefined; deliverySpeed?: undefined; deliveryQuoteToken?: undefined }
);
type PinStatus =
  | { state: "idle" | "checking" | "unknown" }
  | { state: "ok"; city: string; region: string; etaDays: number | null }
  | { state: "unserviceable" };
const pinNotServiceableMessage = "Sorry, we can't deliver to this PIN code yet.";
type CheckoutField = keyof Buyer | keyof Address;
type FieldErrors = Partial<Record<CheckoutField, string>>;

const checkoutFieldOrder: CheckoutField[] = ["firstName", "lastName", "email", "phone", "address1", "address2", "city", "province", "zip"];
const checkoutDetailsError = "Check the highlighted details and try again.";

function validateField(field: CheckoutField, buyer: Buyer, address: Address): string | undefined {
  switch (field) {
    case "firstName":
      if (!buyer.firstName.trim()) return "Enter your first name.";
      if (buyer.firstName.trim().length > 80) return "First name must be 80 characters or fewer.";
      return undefined;
    case "lastName":
      if (!buyer.lastName.trim()) return "Enter your last name.";
      if (buyer.lastName.trim().length > 80) return "Last name must be 80 characters or fewer.";
      return undefined;
    case "email":
      if (!buyer.email.trim()) return "Enter your email address.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email.trim())) return "Enter a valid email address.";
      if (buyer.email.trim().length > 254) return "Email must be 254 characters or fewer.";
      return undefined;
    case "phone": {
      const digits = buyer.phone.replace(/[^\d]/g, "");
      const national = digits.startsWith("91") && digits.length === 12 ? digits.slice(2) : digits;
      if (!/^[6-9]\d{9}$/.test(national)) return "Enter a valid 10-digit Indian mobile number.";
      return undefined;
    }
    case "address1":
      if (address.address1.trim().length < 4) return "Enter your street address (at least 4 characters).";
      if (address.address1.trim().length > 200) return "Address must be 200 characters or fewer.";
      return undefined;
    case "address2":
      if (address.address2.trim().length > 200) return "Address must be 200 characters or fewer.";
      return undefined;
    case "city":
      if (address.city.trim().length < 2) return "Enter your city.";
      if (address.city.trim().length > 100) return "City must be 100 characters or fewer.";
      return undefined;
    case "province":
      if (address.province.trim().length < 2) return "Enter your state or region.";
      if (address.province.trim().length > 100) return "State or region must be 100 characters or fewer.";
      return undefined;
    case "zip":
      if (!/^\d{6}$/.test(address.zip.trim())) return "Enter a valid six-digit PIN code.";
      return undefined;
  }
}

function validateCheckout(buyer: Buyer, address: Address): FieldErrors {
  return Object.fromEntries(checkoutFieldOrder.flatMap((field) => {
    const error = validateField(field, buyer, address);
    return error ? [[field, error]] : [];
  })) as FieldErrors;
}

class CheckoutApiError extends Error {
  constructor(message: string, readonly fieldErrors: FieldErrors = {}, readonly status?: number) {
    super(message);
    this.name = "CheckoutApiError";
  }
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: CashfreeEnvironment }) => {
      checkout: (options: { paymentSessionId: string; redirectTarget: "_modal" }) => Promise<{
        error?: { message?: string };
        redirect?: boolean;
        paymentDetails?: { paymentMessage?: string };
      } | void>;
    };
  }
}

const money = (amount: string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(amount));

async function postJson(url: string, body: unknown) {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new CheckoutApiError("We couldn't reach checkout. Check your connection and try again.");
  }

  const payload: unknown = await response.json().catch(() => null);
  const data = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
  if (!response.ok) {
    const rawFieldErrors = data.fieldErrors && typeof data.fieldErrors === "object" && !Array.isArray(data.fieldErrors)
      ? data.fieldErrors as Record<string, unknown>
      : {};
    const fieldErrors = Object.fromEntries(Object.entries(rawFieldErrors).filter(([field, message]) =>
      checkoutFieldOrder.includes(field as CheckoutField) && typeof message === "string")) as FieldErrors;
    const fallback = response.status >= 500
      ? "Checkout is temporarily unavailable. Please try again shortly."
      : "Checkout could not be prepared. Check your details and try again.";
    throw new CheckoutApiError(typeof data.error === "string" ? data.error : fallback, fieldErrors, response.status);
  }
  return data;
}

function deliveryDays(etaHours: number) {
  const days = Math.ceil(etaHours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

function pinStatusNote(status: PinStatus, carrierRatesEnabled: boolean) {
  if (status.state === "checking") return <small className="cashfree-pin-status" role="status">Checking PIN code…</small>;
  if (status.state === "unserviceable" && !carrierRatesEnabled) return <small className="cashfree-pin-status cashfree-pin-status-bad" role="status">{pinNotServiceableMessage}</small>;
  if (status.state === "ok") {
    const place = [status.city, status.region].filter(Boolean).join(", ");
    if (carrierRatesEnabled) return place ? <small className="cashfree-pin-status" role="status">{place}</small> : null;
    const eta = status.etaDays ? ` in about ${status.etaDays} ${status.etaDays === 1 ? "day" : "days"}` : "";
    return <small className="cashfree-pin-status cashfree-pin-status-ok" role="status">{`We deliver${place ? ` to ${place}` : ""}${eta}.`}</small>;
  }
  return null;
}

export function CashfreeCheckout({ enabled, environment, productionSiteRequired, source, carrierRatesEnabled = false, addressSuggestionsEnabled = false }: {
  enabled: boolean;
  environment: CashfreeEnvironment | null;
  productionSiteRequired: boolean;
  source: CashfreeCheckoutSource;
  carrierRatesEnabled?: boolean;
  addressSuggestionsEnabled?: boolean;
}) {
  const router = useRouter();
  const [sdkReady, setSdkReady] = useState(false);
  const [buyer, setBuyer] = useState<Buyer>({ firstName: "", lastName: "", email: "", phone: "" });
  const [address, setAddress] = useState<Address>({ address1: "", address2: "", city: "", province: "", zip: "" });
  const [groups, setGroups] = useState<DeliveryGroup[]>([]);
  const [selections, setSelections] = useState<DeliverySelection[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [deliveryOptions, setDeliveryOptions] = useState<ShiprocketDeliveryOption[]>([]);
  const [selectedDeliverySpeed, setSelectedDeliverySpeed] = useState<ShiprocketDeliverySpeed>("standard");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const attemptId = useRef<string | null>(null);
  const [pinStatus, setPinStatus] = useState<PinStatus>({ state: "idle" });
  const latestPin = useRef("");
  const selectedCount = useMemo(() => selections.filter((item) => item.deliveryOptionHandle).length, [selections]);

  function setFieldError(field: CheckoutField, error: string | undefined) {
    setFieldErrors((current) => {
      if (!error && !current[field]) return current;
      if (error && current[field] === error) return current;
      const next = { ...current };
      if (error) next[field] = error;
      else delete next[field];
      return next;
    });
  }

  function focusFirstError(errors: FieldErrors) {
    const field = checkoutFieldOrder.find((item) => errors[item]);
    if (field) document.getElementById(`cashfree-${field}`)?.focus();
  }

  function showRequestError(error: unknown, fallback: string) {
    if (error instanceof CheckoutApiError && Object.keys(error.fieldErrors).length) {
      setFieldErrors(error.fieldErrors);
      setMessage(checkoutDetailsError);
      focusFirstError(error.fieldErrors);
      return;
    }
    setMessage(error instanceof Error ? error.message : fallback);
  }

  function validateOnBlur(field: CheckoutField) {
    setFieldError(field, validateField(field, buyer, address));
  }

  function clearFieldErrorSummary() {
    setMessage((current) => current === checkoutDetailsError ? "" : current);
  }

  function updateBuyer(key: keyof Buyer, value: string) {
    const nextBuyer = { ...buyer, [key]: value };
    setBuyer(nextBuyer);
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      const error = validateField(key, nextBuyer, address);
      if (error) next[key] = error;
      else delete next[key];
      return next;
    });
    clearFieldErrorSummary();
    attemptId.current = null;
    setQuote(null);
    setGroups([]);
    setDeliveryOptions([]);
    setSelectedDeliverySpeed("standard");
    setSelections([]);
  }

  function applyAddress(nextAddress: Address, fields: Array<keyof Address>) {
    setAddress(nextAddress);
    setFieldErrors((current) => {
      const next = { ...current };
      for (const field of fields) {
        if (!current[field]) continue;
        const error = validateField(field, buyer, nextAddress);
        if (error) next[field] = error;
        else delete next[field];
      }
      return next;
    });
    clearFieldErrorSummary();
    attemptId.current = null;
    setQuote(null);
    setGroups([]);
    setDeliveryOptions([]);
    setSelectedDeliverySpeed("standard");
    setSelections([]);
    if (fields.includes("zip")) void checkPincode(nextAddress.zip.trim());
  }

  function updateAddress(key: keyof Address, value: string) {
    applyAddress({ ...address, [key]: value }, [key]);
  }

  function selectAddress(suggestion: AddressSuggestion) {
    const sameCity = !suggestion.city || suggestion.city.toLowerCase() === address.city.trim().toLowerCase();
    const sameProvince = !suggestion.province || suggestion.province.toLowerCase() === address.province.trim().toLowerCase();
    const samePin = !suggestion.zip || suggestion.zip === address.zip.trim();
    const nextAddress = {
      ...address,
      address1: suggestion.address1,
      city: suggestion.city ?? (sameProvince && samePin ? address.city : ""),
      province: suggestion.province ?? (samePin ? address.province : ""),
      zip: suggestion.zip ?? (sameCity && sameProvince ? address.zip : ""),
    };
    applyAddress(nextAddress, ["address1", "city", "province", "zip"]);
  }

  async function checkPincode(pin: string) {
    latestPin.current = pin;
    if (!/^\d{6}$/.test(pin)) {
      setPinStatus({ state: "idle" });
      return;
    }
    setPinStatus({ state: "checking" });
    try {
      const result = await postJson("/api/shipping/pincode", { pin }) as { serviceable?: boolean; city?: string; state?: string; etaDays?: number | null };
      if (latestPin.current !== pin) return;
      if (result.serviceable === false) {
        setPinStatus({ state: "unserviceable" });
        return;
      }
      const city = result.city || "";
      const region = result.state || "";
      setPinStatus({ state: "ok", city, region, etaDays: result.etaDays ?? null });
      setAddress((current) => current.zip === pin ? { ...current, city: current.city.trim() ? current.city : city, province: current.province.trim() ? current.province : region } : current);
    } catch {
      // The PIN preview is optional. Checkout gets a separate delivery quote.
      if (latestPin.current === pin) setPinStatus({ state: "unknown" });
    }
  }

  function checkoutBody(deliverySelections?: DeliverySelection[], deliverySpeed?: ShiprocketDeliverySpeed) {
    return {
      source,
      buyer,
      address,
      ...(deliverySelections ? { deliverySelections } : {}),
      ...(deliverySpeed ? { deliverySpeed } : {}),
    };
  }

  type CarrierQuote = { deliveryOptions?: ShiprocketDeliveryOption[]; deliverySpeed?: ShiprocketDeliverySpeed; carrier?: ShiprocketRate; total?: Pick<Quote, "amount" | "currencyCode">; deliveryQuoteToken?: string };

  function applyCarrierQuote(result: CarrierQuote): boolean {
    const options = result.deliveryOptions;
    const hasStandard = options?.some((option) => option.speed === "standard" && option.rate);
    const hasPrime = options?.some((option) => option.speed === "prime");
    if (!options || options.length !== 2 || !hasStandard || !hasPrime || !result.deliverySpeed || !result.carrier || result.total?.currencyCode !== "INR" || !result.deliveryQuoteToken) return false;
    setGroups([]);
    setSelections([]);
    setDeliveryOptions(options);
    setSelectedDeliverySpeed(result.deliverySpeed);
    setQuote({ ...result.total, carrier: result.carrier, deliverySpeed: result.deliverySpeed, deliveryQuoteToken: result.deliveryQuoteToken });
    return true;
  }

  async function chooseDeliverySpeed(speed: ShiprocketDeliverySpeed) {
    attemptId.current = null;
    setSelectedDeliverySpeed(speed);
    setQuote(null);
    setBusy(true);
    setMessage("");
    try {
      const result = await postJson("/api/payments/cashfree/shipping-options", checkoutBody(undefined, speed)) as CarrierQuote;
      if (!applyCarrierQuote(result)) throw new Error("We couldn't calculate the order total. Check delivery and try again.");
    } catch (error) {
      showRequestError(error, "The delivery total could not be updated. Check delivery and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function getDeliveryOptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    attemptId.current = null;
    setMessage("");
    setQuote(null);
    const errors = validateCheckout(buyer, address);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      setMessage(checkoutDetailsError);
      focusFirstError(errors);
      return;
    }
    if (pinStatus.state === "unserviceable" && !carrierRatesEnabled) {
      setMessage(pinNotServiceableMessage);
      document.getElementById("cashfree-zip")?.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await postJson("/api/payments/cashfree/shipping-options", checkoutBody()) as CarrierQuote & { groups?: DeliveryGroup[] };
      if (applyCarrierQuote(result)) return;
      const nextGroups = result.groups || [];
      if (!nextGroups.length || nextGroups.some((group) => !group.options.length)) throw new Error("No delivery methods are available for this address.");
      const defaultSelections = nextGroups.map((group) => ({ deliveryGroupId: group.id, deliveryOptionHandle: group.options[0]!.handle }));
      const selected = await postJson("/api/payments/cashfree/shipping-options", checkoutBody(defaultSelections)) as { total?: Quote };
      setGroups(nextGroups);
      setSelections(defaultSelections);
      if (selected.total?.currencyCode === "INR") setQuote(selected.total);
      else throw new Error("We couldn't calculate the order total. Check delivery and try again.");
    } catch (error) {
      showRequestError(error, "Delivery options could not be loaded. Check your details and try again.");
    } finally {
      setBusy(false);
    }
  }

  function updateSelection(groupId: string, handle: string) {
    attemptId.current = null;
    setSelections((current) => current.map((selection) => selection.deliveryGroupId === groupId ? { ...selection, deliveryOptionHandle: handle } : selection));
    setQuote(null);
  }

  async function updateTotal() {
    setBusy(true);
    setMessage("");
    try {
      const selected = await postJson("/api/payments/cashfree/shipping-options", checkoutBody(selections)) as { total?: Quote };
      if (!selected.total || selected.total.currencyCode !== "INR") throw new Error("We couldn't calculate the order total. Check delivery and try again.");
      setQuote(selected.total);
    } catch (error) {
      showRequestError(error, "The delivery total could not be updated. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    if (!quote || !sdkReady || !window.Cashfree) return;
    setBusy(true);
    setMessage("");
    try {
      if (!attemptId.current) attemptId.current = crypto.randomUUID();
      const result = await postJson("/api/payments/cashfree/create-order", {
        ...checkoutBody(quote.carrier ? undefined : selections, quote.carrier ? quote.deliverySpeed : undefined),
        ...(quote.carrier ? { deliveryQuoteToken: quote.deliveryQuoteToken } : {}),
        attemptId: attemptId.current,
      }) as { orderId?: string; paymentSessionId?: string; mode?: string };
      if ((result.mode !== "sandbox" && result.mode !== "production") || result.mode !== environment || !result.orderId || !result.paymentSessionId) {
        throw new Error("We couldn't prepare your payment. Refresh checkout and try again.");
      }
      const cashfree = window.Cashfree({ mode: result.mode });
      const checkoutResult = await cashfree.checkout({ paymentSessionId: result.paymentSessionId, redirectTarget: "_modal" });
      if (checkoutResult?.error) throw new Error("We couldn't open payment. Try again.");
      if (checkoutResult?.paymentDetails) {
        router.replace(`/checkout/result?order_id=${encodeURIComponent(result.orderId)}`);
        return;
      }
      if (checkoutResult?.redirect) return;
      throw new Error("The payment window closed before payment was confirmed. You can try again.");
    } catch (error) {
      if (quote.carrier && error instanceof CheckoutApiError && [409, 422].includes(error.status ?? 0)) {
        setQuote(null);
        setDeliveryOptions([]);
        setSelectedDeliverySpeed("standard");
        attemptId.current = null;
      }
      showRequestError(error, "We couldn't open payment. Try again.");
      setBusy(false);
    }
  }

  if (!enabled || !environment) {
    const heading = productionSiteRequired ? "Continue on our secure website" : environment === "sandbox" ? "Test checkout is unavailable" : "Checkout is unavailable";
    const copy = productionSiteRequired
      ? "Open the official Project Beej website to continue to payment."
      : "Please contact us if you need help placing an order.";
    return <section className="cashfree-checkout-card"><h2>{heading}</h2><p>{copy}</p><Link className="button button-dark" href={source === "buy-now" ? "/shop" : "/cart"}>RETURN TO {source === "buy-now" ? "SHOP" : "BAG"}</Link></section>;
  }

  return (
    <>
      <Script src="https://sdk.cashfree.com/js/v3/cashfree.js" strategy="afterInteractive" onReady={() => setSdkReady(true)} onError={() => setMessage("Payment could not load. Check your connection and try again.")} />
      <section className="cashfree-checkout-card">
        <div className={`cashfree-mode-label cashfree-mode-${environment}`}>{environment === "production" ? "LIVE PAYMENT" : "TEST PAYMENT"}</div>
        <p className="checkout-note">{environment === "production"
          ? "We’ll confirm your order once your payment goes through."
          : "Payments in this checkout are simulated. Completed payments create test orders."}</p>
        <form className="cashfree-checkout-form" onSubmit={getDeliveryOptions} noValidate>
          <h2>Contact and delivery</h2>
          <fieldset className="cashfree-form-grid" disabled={busy}>
            <label>First name<input id="cashfree-firstName" name="firstName" required autoComplete="given-name" maxLength={80} aria-invalid={Boolean(fieldErrors.firstName)} aria-describedby={fieldErrors.firstName ? "cashfree-firstName-error" : undefined} onBlur={() => validateOnBlur("firstName")} value={buyer.firstName} onChange={(event) => updateBuyer("firstName", event.target.value)} />{fieldErrors.firstName ? <small className="cashfree-field-error" id="cashfree-firstName-error">{fieldErrors.firstName}</small> : null}</label>
            <label>Last name<input id="cashfree-lastName" name="lastName" required autoComplete="family-name" maxLength={80} aria-invalid={Boolean(fieldErrors.lastName)} aria-describedby={fieldErrors.lastName ? "cashfree-lastName-error" : undefined} onBlur={() => validateOnBlur("lastName")} value={buyer.lastName} onChange={(event) => updateBuyer("lastName", event.target.value)} />{fieldErrors.lastName ? <small className="cashfree-field-error" id="cashfree-lastName-error">{fieldErrors.lastName}</small> : null}</label>
            <label>Email<input id="cashfree-email" name="email" required type="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? "cashfree-email-error" : undefined} onBlur={() => validateOnBlur("email")} value={buyer.email} onChange={(event) => updateBuyer("email", event.target.value)} />{fieldErrors.email ? <small className="cashfree-field-error" id="cashfree-email-error">{fieldErrors.email}</small> : null}</label>
            <label>Mobile number<input id="cashfree-phone" name="phone" required type="tel" inputMode="tel" autoComplete="tel-national" maxLength={18} placeholder="10-digit mobile number" aria-invalid={Boolean(fieldErrors.phone)} aria-describedby={fieldErrors.phone ? "cashfree-phone-error" : undefined} onBlur={() => validateOnBlur("phone")} value={buyer.phone} onChange={(event) => updateBuyer("phone", event.target.value)} />{fieldErrors.phone ? <small className="cashfree-field-error" id="cashfree-phone-error">{fieldErrors.phone}</small> : null}</label>
            <CheckoutAddressField enabled={addressSuggestionsEnabled} disabled={busy} source={source} value={address.address1} error={fieldErrors.address1} onChange={(value) => updateAddress("address1", value)} onBlur={() => validateOnBlur("address1")} onSelect={selectAddress} />
            <label className="cashfree-form-wide">Address line 2 <span>(optional)</span><input id="cashfree-address2" name="address2" autoComplete="address-line2" maxLength={200} aria-invalid={Boolean(fieldErrors.address2)} aria-describedby={fieldErrors.address2 ? "cashfree-address2-error" : undefined} onBlur={() => validateOnBlur("address2")} value={address.address2} onChange={(event) => updateAddress("address2", event.target.value)} />{fieldErrors.address2 ? <small className="cashfree-field-error" id="cashfree-address2-error">{fieldErrors.address2}</small> : null}</label>
            <label>City<input id="cashfree-city" name="city" required autoComplete="address-level2" maxLength={100} aria-invalid={Boolean(fieldErrors.city)} aria-describedby={fieldErrors.city ? "cashfree-city-error" : undefined} onBlur={() => validateOnBlur("city")} value={address.city} onChange={(event) => updateAddress("city", event.target.value)} />{fieldErrors.city ? <small className="cashfree-field-error" id="cashfree-city-error">{fieldErrors.city}</small> : null}</label>
            <label>State<input id="cashfree-province" name="province" required autoComplete="address-level1" maxLength={100} aria-invalid={Boolean(fieldErrors.province)} aria-describedby={fieldErrors.province ? "cashfree-province-error" : undefined} onBlur={() => validateOnBlur("province")} value={address.province} onChange={(event) => updateAddress("province", event.target.value)} />{fieldErrors.province ? <small className="cashfree-field-error" id="cashfree-province-error">{fieldErrors.province}</small> : null}</label>
            <label>PIN code<input id="cashfree-zip" name="zip" required inputMode="numeric" autoComplete="postal-code" maxLength={6} pattern="[0-9]{6}" aria-invalid={Boolean(fieldErrors.zip)} aria-describedby={fieldErrors.zip ? "cashfree-zip-error" : undefined} onBlur={() => validateOnBlur("zip")} value={address.zip} onChange={(event) => updateAddress("zip", event.target.value)} />{fieldErrors.zip ? <small className="cashfree-field-error" id="cashfree-zip-error">{fieldErrors.zip}</small> : pinStatusNote(pinStatus, carrierRatesEnabled)}</label>
          </fieldset>
          <button className="button button-outline" type="submit" disabled={busy}>{busy ? "Checking delivery…" : "CHECK DELIVERY OPTIONS"}</button>
        </form>

        {groups.length || deliveryOptions.length ? <div className="cashfree-delivery-options">
          <h2>Delivery method</h2>
          {deliveryOptions.length ? <fieldset className="cashfree-shipping-choices" disabled={busy}>
            <legend>Choose a delivery speed</legend>
            {deliveryOptions.map((option) => <label className={`cashfree-shipping-choice${selectedDeliverySpeed === option.speed ? " is-selected" : ""}${option.rate ? "" : " is-unavailable"}`} key={option.speed}>
              <input type="radio" name="cashfree-delivery-speed" value={option.speed} checked={selectedDeliverySpeed === option.speed} disabled={busy || !option.rate} onChange={() => void chooseDeliverySpeed(option.speed)} />
              <span className="cashfree-shipping-choice-copy">
                <span className="cashfree-shipping-choice-heading"><strong>{option.title}</strong>{option.rate ? <strong>{money(option.rate.amount)}</strong> : null}</span>
                {option.rate ? <small>{option.speed === "prime" ? "Cheapest under 4 days" : "Lowest price"} · {option.rate.title} · {deliveryDays(option.rate.etaHours)}</small> : <small>Not available for this PIN code</small>}
              </span>
            </label>)}
          </fieldset> : null}
          {groups.map((group, index) => <label key={group.id}>Delivery option {groups.length > 1 ? index + 1 : ""}<select value={selections.find((item) => item.deliveryGroupId === group.id)?.deliveryOptionHandle || ""} onChange={(event) => updateSelection(group.id, event.target.value)}>
            {group.options.map((option) => <option key={option.handle} value={option.handle}>{option.title} · {money(option.amount)}</option>)}
          </select>{group.options.find((option) => option.handle === selections.find((item) => item.deliveryGroupId === group.id)?.deliveryOptionHandle)?.description ? <small>{group.options.find((option) => option.handle === selections.find((item) => item.deliveryGroupId === group.id)?.deliveryOptionHandle)?.description}</small> : null}</label>)}
          {groups.length ? <button className="text-link" type="button" onClick={updateTotal} disabled={busy || selectedCount !== groups.length}>{busy ? "Updating…" : "UPDATE ORDER TOTAL"}</button> : null}
          {quote ? <div className="cashfree-total-row"><span>Order total</span><strong>{money(quote.amount)}</strong></div> : null}
          <button className="button button-sage" type="button" onClick={pay} disabled={busy || !quote || !sdkReady}>{busy ? "Preparing payment…" : sdkReady ? "Pay" : "Loading secure checkout…"}</button>
        </div> : null}
        {message ? <p className="form-message" role="alert" aria-live="assertive">{message}</p> : null}
        <Link href={source === "buy-now" ? "/shop" : "/cart"} className="text-link">← Return to {source === "buy-now" ? "shop" : "bag"}</Link>
      </section>
    </>
  );
}
