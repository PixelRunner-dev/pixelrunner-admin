import type { ITypeaheadOption } from '@/ws/api/applets.ts';

/**
 * `locationbased` and `typeahead` fields are saved as the JSON string
 * `{"display": ..., "value": ...}`; applets read it with
 * `json.decode(config.get(id))["value"]`.
 */
export function serializeSchemaOption({ display, value }: ITypeaheadOption): string {
  return JSON.stringify({ display, value });
}

export function parseSchemaOption(saved: unknown): ITypeaheadOption | null {
  if (typeof saved !== 'string' || !saved) return null;
  try {
    const parsed: unknown = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !('value' in parsed)) return null;
    const option = parsed as { display?: unknown; value: ITypeaheadOption['value'] };
    return {
      display: typeof option.display === 'string' ? option.display : String(option.value),
      value: option.value
    };
  } catch {
    return null;
  }
}
