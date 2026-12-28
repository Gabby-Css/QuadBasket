import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './styles.css';
import { render } from 'preact';
import { App, Twice } from './app';
import { native, ready } from './shell';
import { store } from './store';

const root = document.getElementById('app')!;
function begin() {
  store.start();
  render(<App />, root);
  root.dataset.ready = '1';
  ready();
  void store.resumeBroker();
}
// In a browser two open tabs would overwrite each other's results, so only the first one runs.
if (!native && navigator.locks) {
  void navigator.locks.request('quadbasket', { ifAvailable: true }, (lock) => {
    if (!lock) { render(<Twice />, root); return; }
    begin();
    return new Promise<void>(() => {});
  });
} else begin();
