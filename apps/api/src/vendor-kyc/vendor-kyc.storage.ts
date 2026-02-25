import { Injectable, InternalServerErrorException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

function mustNonEmpty(v: string | undefined, name: string) {
  const s = (v ?? "").trim();
  if (!s) throw new Error(`Missing ${name}`);
  return s;
}

function envBool(v: string | undefined, def: boolean) {
  if (v == null) return def;
  const s = String(v).toLowerCase();
  return s === "1" || s === "true" || s === "yes";
}

@Injectable()
export class VendorKycStorage {
  private readonly bucket: string;
  private readonly ttlSeconds: number;
  private readonly s3: S3Client;

  constructor(private readonly config: ConfigService) {
    this.bucket = mustNonEmpty(this.config.get<string>("KYC_S3_BUCKET"), "KYC_S3_BUCKET");
    this.ttlSeconds = Number(this.config.get<string>("KYC_PRESIGN_TTL_SECONDS") ?? "300") || 300;

    const region = mustNonEmpty(this.config.get<string>("KYC_S3_REGION"), "KYC_S3_REGION");
    const accessKeyId = mustNonEmpty(this.config.get<string>("KYC_S3_ACCESS_KEY"), "KYC_S3_ACCESS_KEY");
    const secretAccessKey = mustNonEmpty(this.config.get<string>("KYC_S3_SECRET_KEY"), "KYC_S3_SECRET_KEY");

    const endpoint = (this.config.get<string>("KYC_S3_ENDPOINT") ?? "").trim() || undefined;
    const forcePathStyle = envBool(this.config.get<string>("KYC_S3_FORCE_PATH_STYLE"), false);

    this.s3 = new S3Client({
      region,
      credentials: { accessKeyId, secretAccessKey },
      endpoint,
      forcePathStyle,
    });
  }

  async presignPut(params: { storageKey: string; contentType: string }) {
    try {
      const cmd = new PutObjectCommand({
        Bucket: this.bucket,
        Key: params.storageKey,
        ContentType: params.contentType,
      });

      const putUrl = await getSignedUrl(this.s3, cmd, { expiresIn: this.ttlSeconds });
      return { putUrl, storageKey: params.storageKey, expiresInSeconds: this.ttlSeconds };
    } catch {
      throw new InternalServerErrorException("KYC_STORAGE_PRESIGN_PUT_FAILED");
    }
  }

  async presignGet(params: { storageKey: string }) {
    try {
      const cmd = new GetObjectCommand({
        Bucket: this.bucket,
        Key: params.storageKey,
      });

      const getUrl = await getSignedUrl(this.s3, cmd, { expiresIn: this.ttlSeconds });
      return { getUrl, expiresInSeconds: this.ttlSeconds };
    } catch {
      throw new InternalServerErrorException("KYC_STORAGE_PRESIGN_GET_FAILED");
    }
  }

  async head(storageKey: string) {
    const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: storageKey }));
    return {
      size: Number(r.ContentLength ?? 0),
      mime: String(r.ContentType ?? ""),
    };
  }

  /**
   * Backward-compatible API used by your admin assets controller.
   */
  async openReadStream(storageKey: string): Promise<{ stream: NodeJS.ReadableStream; size: number }> {
    const head = await this.head(storageKey);

    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: storageKey }));
    const stream = r.Body as any as NodeJS.ReadableStream;

    return { stream, size: head.size };
  }
}