// The tutornearme theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in tutornearme.settings.json and the generated tutornearme.settings.ts;
// change them with `astryx experimental theme editor set tutornearme ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {tutornearmeSettings} from './tutornearme.settings';

export const tutornearmeTheme = defineTheme({
  extends: tutornearmeSettings,
  name: 'tutornearme',
});
