import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error.js';
import type { AttributeDefinitionRecord } from '../categories/categories.repository.js';

export function validateProductAttributes(
  definitions: AttributeDefinitionRecord[],
  rawAttributes: Record<string, unknown>,
): Record<string, unknown> {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const def of definitions) {
    let fieldSchema: z.ZodTypeAny;

    switch (def.type) {
      case 'TEXT':
        fieldSchema = z.string().trim().min(1, `${def.label} doit être un texte non vide.`);
        break;
      case 'NUMBER':
        fieldSchema = z.number({ message: `${def.label} doit être un nombre.` }).finite();
        break;
      case 'BOOLEAN':
        fieldSchema = z.boolean({ message: `${def.label} doit être un booléen.` });
        break;
      case 'ENUM': {
        const opts = Array.isArray(def.options)
          ? def.options.filter((v): v is string => typeof v === 'string' && v.length > 0)
          : [];
        if (opts.length === 0) {
          fieldSchema = z.string();
        } else {
          fieldSchema = z.enum(opts as [string, ...string[]], {
            message: `${def.label} doit être l'une des valeurs : ${opts.join(', ')}.`,
          });
        }
        break;
      }
    }

    shape[def.key] = def.isRequired ? fieldSchema : fieldSchema.optional();
  }

  const schema = z.object(shape).strict();
  const parsed = schema.safeParse(rawAttributes);

  if (!parsed.success) {
    throw AppError.validation(
      parsed.error.issues.map((issue) => ({
        path: `body.attributes${issue.path.length > 0 ? `.${issue.path.join('.')}` : ''}`,
        message: issue.message,
      })),
      'Les attributs du produit ne respectent pas le schéma de la catégorie.',
    );
  }

  return parsed.data;
}
