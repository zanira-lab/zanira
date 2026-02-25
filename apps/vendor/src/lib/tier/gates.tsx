import type { VendorMe } from "./types";

export function hasFeature(me: VendorMe, key: keyof VendorMe["features"]) {
  return !!me.features[key];
}
