// Puts the PDF guide and the MetaTrader file next to the app, so both can be saved from the Guide screen.
import { copyFileSync } from 'node:fs';
const root = new URL('..', import.meta.url);
copyFileSync(new URL('docs/QuadBasket-Guide.pdf', root), new URL('ui/public/QuadBasket-Guide.pdf', root));
copyFileSync(new URL('mt5/QuadBasket.mq5', root), new URL('ui/public/QuadBasket.mq5', root));
