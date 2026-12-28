import { serviceMessage } from '../shared/service-message';
import { chineseSite, uiText } from '../shared/site-language';

// The replay API sends Chinese UI strings. Browser diagnostics and gateway errors
// are not translation keys. Keep the source text here, as the view calls uiText.
export function replayMessage(value: unknown, fallback: string) {
  if (value instanceof Error) {
    if (value.name !== 'Error') return fallback;
    value = value.message;
  }
  const message = serviceMessage(value, fallback);
  if (!/\p{Script=Han}/u.test(message)) return fallback;
  return chineseSite || uiText(message) !== message ? message : fallback;
}
