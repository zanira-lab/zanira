export type PutObjectArgs = {
  key: string;
  contentType: string;
  body: Buffer;
};

export abstract class StorageService {
  abstract putObject(args: PutObjectArgs): Promise<{ key: string }>;
}
