import { z } from "zod";
import { metadataFields } from "../../database/schema";

type MetadataField = typeof metadataFields.$inferSelect;

/** Builds, at runtime, the Zod schema of the custom fields a client defined for one document type. */
export function buildMetadataSchema(fields: MetadataField[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    const options = (f.options ?? []) as [string, ...string[]];
    let s: z.ZodTypeAny;
    switch (f.dataType) {
      case "text":        s = z.string().trim().min(1); break;
      case "number":      s = z.coerce.number(); break;
      case "date":        s = z.coerce.date().transform((d) => d.toISOString().slice(0, 10)); break;
      case "boolean":     s = z.boolean(); break;
      case "select":      s = z.enum(options); break;
      case "multiselect": s = z.array(z.enum(options)); break;
    }
    shape[f.key] = f.required ? s : s.optional();
  }
  return z.object(shape).strict(); // keys the type does not define are refused
}
