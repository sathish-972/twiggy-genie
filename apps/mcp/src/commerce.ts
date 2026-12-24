import type { z } from 'zod';
import { ERROR_CODES, apiErrorSchema } from '@twiggy-genie/shared';

export class CommerceError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

const codes = new Set<string>(Object.values(ERROR_CODES));

// The caller can select only validated resource IDs. The API origin is configuration,
// and neither redirects nor upstream response text can flow through to the client.
export class Commerce {
  constructor(
    private readonly origin: string,
    private readonly authorization?: string,
    private readonly visitor?: { key: string; ip: string },
  ) {}

  async request<T extends z.ZodType>(
    path: string,
    schema: T,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
    body?: unknown,
  ): Promise<z.output<T>> {
    try {
      const response = await fetch(this.origin + path, {
        method,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: {
          ...(this.visitor && {
            'x-twiggy-proxy': this.visitor.key,
            'x-twiggy-visitor': this.visitor.ip,
          }),
          ...(this.authorization && { authorization: this.authorization }),
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const error = apiErrorSchema.safeParse(data);
        if (error.success && codes.has(error.data.error.code) && response.status < 500) {
          throw new CommerceError(error.data.error.code, response.status);
        }
        throw new CommerceError('COMMERCE_UNAVAILABLE', 502);
      }
      return schema.parse(data);
    } catch (e) {
      if (e instanceof CommerceError) throw e;
      throw new CommerceError('COMMERCE_UNAVAILABLE', 502);
    }
  }
}
