import { Injectable } from "@nestjs/common";
import { StorageService, PutObjectArgs } from "./storage.service";
import * as fs from "fs/promises";
import * as path from "path";

@Injectable()
export class LocalStorageService extends StorageService {
  private base = path.join(process.cwd(), "tmp_uploads");

  async putObject(args: PutObjectArgs): Promise<{ key: string }> {
    await fs.mkdir(this.base, { recursive: true });
    const full = path.join(this.base, args.key);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, args.body);
    return { key: args.key };
  }
}
