import preview from '../data/preview-editorial.json';
import type {Editorial, Media, PageCopy, State} from './model';

/** First published guide: real directory entries, official sources, no invented photos or ratings. */
const publishedGuide: Editorial = {
  id: 'weekend-in-puerto-princesa',
  title: 'A weekend in Puerto Princesa',
  destination: 'puerto-princesa',
  status: 'published',
  category: 'Weekend guide',
  excerpt: 'Start with nature, find something good to eat and discover the city at your own pace.',
  cover: '/api/media?id=site-assets&file=preview-beach.webp',
  imageAlt: 'A sandy Palawan beach with boats resting on clear blue water',
  author: 'IslaVista editorial team',
  authorType: 'agent',
  businesses: 'BIZ-E549ECCC BIZ-A50816EB BIZ-79D60E23 BIZ-A77EB576 BIZ-E247651F BIZ-FF7C829E BIZ-9BC85E75',
  body: "A weekend in Puerto Princesa starts with the Underground River, a UNESCO-listed 8.2 km river that reaches the sea about 76 km northwest of the city. The park admits 900 visitors a day and enforces a no-permit, no-entry rule, so get your permit before you travel; tours run from 8am to 4pm and City Tourism lists permits at PHP 175 to PHP 250. From Sabang Wharf, pump boats take about 20 minutes to the park. Back in the city, the directory lists Gold Cup Specialty Coffee Roasters on Abad Santos Street and Dahon at Dagat at Baywalk Park for a slow lunch. On day two, Honda Bay is about 20 minutes from the city proper; City Tourism lists a PHP 300 tricycle to Sta. Lourdes or a PHP 25 jeepney, with community-run boats visiting Cowrie and Arrecife. Our directory also lists Star Fish Island, which is worth confirming with the operator. For dinner, Dampa sa Mansion Seafood Restaurant is listed on Mitra Road, and Southwind Resort Palawan is listed on South National Highway. Every place linked here is a directory entry awaiting local review, so confirm hours and prices directly. Sources: UNESCO (whc.unesco.org/en/list/652), City Tourism PPUR (citytourism.puertoprincesa.ph/ppur), PPUR advisory (undergroundriver.puertoprincesa.ph), City Tourism Honda Bay (citytourism.puertoprincesa.ph/honda-bay-tour). Checked 29 November 2026.",
};

/**
 * Bundled concept editorial for the presentation build.
 *
 * The files live in `public/preview-media` and are served through the normal
 * managed-media route, so Admin can still replace them. This is only applied
 * when a workspace has no editorial at all; once an editor saves, the stored
 * copy wins and `previewSeeded` keeps an intentionally empty page empty.
 */
const content = preview as {
  hero: string;
  pages: Partial<PageCopy>;
  media: Media[];
  collections: Editorial[];
  guides: Editorial[];
};

export function withPreviewEditorial(state: State): State {
  const guides = [
    publishedGuide,
    ...state.settings.guides.filter(item => item.id !== 'weekend-in-puerto-princesa' && item.id !== 'preview-weekend-in-puerto-princesa'),
  ];
  const base: State = {...state, settings: {...state.settings, guides}};
  if (state.previewSeeded) return base;
  if (state.settings.collections.length || state.settings.guides.length) return base;

  const known = new Set(state.media.map(item=>`${item.business_id}/${item.filename}`));
  const extraMedia = content.media.filter(item=>!known.has(`${item.business_id}/${item.filename}`));
  const pages = {...state.settings.pages};
  for (const [key, value] of Object.entries(content.pages)) {
    if (value && !pages[key as keyof PageCopy]) pages[key as keyof PageCopy] = value;
  }

  return {
    ...base,
    previewSeeded: true,
    media: [...extraMedia, ...base.media],
    settings: {
      ...base.settings,
      pages,
      collections: content.collections.map(item=>({...item})),
      guides: [publishedGuide, ...content.guides.filter(item => item.id !== 'preview-weekend-in-puerto-princesa').map(item=>({...item}))],
      destinations: base.settings.destinations.map(destination=>
        destination.slug==='puerto-princesa'&&content.hero&&!destination.hero?{...destination,hero:content.hero}:destination,
      ),
    },
  };
}