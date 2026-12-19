import Link from "next/link";
import { QuoteCheckout } from "@/components/checkout/QuoteCheckout";

export const metadata = {
  title: "Checkout | FacilPay",
};

export default function HostedCheckoutPage() {
  return (
    <main className="stellar-page">
      <header className="stellar-header">
        <Link className="stellar-brand" href="/" aria-label="FacilPay home"><span>f</span> facilpay<span className="stellar-period">.</span></Link>
        <span className="stellar-secure"><i /> SECURE CHECKOUT</span>
      </header>
      <QuoteCheckout />
      <footer className="stellar-footer">Payments powered by <b>facilpay.</b></footer>
    </main>
  );
}