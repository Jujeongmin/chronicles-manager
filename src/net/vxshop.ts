import { VXShop } from "@verse8/platform/vanilla";
import { PRODUCT_IDS, type ProductId } from "../game/rules/economy";

// The VX Shop, the only place that calls the Verse8 platform's shop (see docs/VERSE8_SDK_NOTES.md).
// Prices come from the shop; an item the shop does not answer for cannot be bought. Nothing is paid
// here: the server's $onItemPurchased pays, and the screen reads the profile again when the
// payment window closes.

export interface ShopOffer {
  price: number;
  purchasable: boolean;
}

let started = false;

function start(): void {
  if (started) return;
  started = true;
  VXShop.init();
}

function offers(): Record<ProductId, ShopOffer | null> {
  const out = {} as Record<ProductId, ShopOffer | null>;
  for (const id of PRODUCT_IDS) {
    const item = VXShop.getItem(id);
    out[id] = item ? { price: item.price, purchasable: item.purchasable && !item.purchaseLimitReached } : null;
  }
  return out;
}

// The shop's items now, and again whenever they change. Answers the unsubscribe.
export function watchShop(fn: (offers: Record<ProductId, ShopOffer | null>) => void): () => void {
  start();
  fn(offers());
  return VXShop.subscribe(() => fn(offers()));
}

// Opens the payment window for a product (from a click).
export function buyProduct(id: ProductId): void {
  start();
  VXShop.buyItem(id);
}

// Called when the payment window closes (bought or not): read the profile again then.
export function onShopClose(fn: () => void): () => void {
  start();
  return VXShop.onClose(() => {
    void VXShop.refresh().catch(() => undefined);
    fn();
  });
}
