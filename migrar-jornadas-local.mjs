import {getPlatformProxy} from 'wrangler';
import {convertLegacySessions} from './src/production-db.mjs';

const {env, dispose} = await getPlatformProxy();
try {
  const count = await convertLegacySessions(env.DB);
  console.log(`Jornadas convertidas: ${count}.`);
} finally {
  await dispose();
}
