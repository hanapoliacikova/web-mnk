// MNK Plánovač: každých 5 minút zverejní naplánované posty na Instagram a Facebook (netlify/plan-meta.mjs).
import { getStore } from '@netlify/blobs';
import { spracujRad } from './plan.mjs';
import { metaNastavene } from '../plan-meta.mjs';

export const config = { schedule: '*/5 * * * *' };

export default async () => {
  if (!metaNastavene()) return new Response('META_TOKEN nie je nastavený', { status: 200 });
  const vysledky = await spracujRad(getStore({ name: 'plan', consistency: 'strong' }));
  if (vysledky.length) console.log('MNK Plánovač zverejnenie', JSON.stringify(vysledky));
  return new Response('ok');
};
