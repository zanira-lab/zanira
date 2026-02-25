import { SetMetadata } from "@nestjs/common";
import { ABAC_META } from "./abac.constants";

export type AbacResourceLoader = (req: any) => Promise<any>;

export function AbacLoadResource(loader: AbacResourceLoader) {
  return SetMetadata(ABAC_META.resourceLoader, loader);
}
