import { siteLanguage, uiText } from '../shared/site-language';
import { makeDetailLanguage } from './detailLanguages';

export const detailWords = makeDetailLanguage(siteLanguage, uiText);
