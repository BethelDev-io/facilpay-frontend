"use client";

import { useState } from "react";
import { PosTerminal } from "@/components/pos/PosTerminal";
import { PaymentStreamProvider } from "@/lib/payment-stream-context";
import { DEFAULT_CONNECTED_WALLET, getOnboardingState } from "@/lib/storage";

export default function PosPage() {
  const [accountId] = useState(() => {
    const settlement = getOnboardingState().settlement;
    return settlement.address || settlement.connectedWalletAddress || DEFAULT_CONNECTED_WALLET;
  });

  return (
    <PaymentStreamProvider initialAccountId={accountId}>
      <PosTerminal destination={accountId} />
    </PaymentStreamProvider>
  );
}
