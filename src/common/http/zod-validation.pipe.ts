import { BadRequestException, PipeTransform } from "@nestjs/common";
import { z } from "zod";

/** Validates a body or query against a Zod schema: `@Body(new ZodValidationPipe(MyDto))` */
export class ZodValidationPipe<T extends z.ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw zodError("Validation failed", result.error);
    return result.data;
  }
}

export function zodError(message: string, error: z.ZodError, prefix: string[] = []) {
  return new BadRequestException({
    message,
    errors: error.issues.map((i) => ({ path: [...prefix, ...i.path.map(String)].join("."), message: i.message })),
  });
}
