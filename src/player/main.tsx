import { StrictMode } from 'react';
import { VehicleNamesProvider } from '../shared/vehicle-display-names';
import { renderSite } from '../shared/render-site';
import PlayerPage from './PlayerPage';
import { loadReplayTables } from '../replays/game-tables';
import { canQueryPlayers, leavePlayerPage } from './access';
import '../uid/uid.css';
import '../replays/replays.css';
import './player.css';
void canQueryPlayers().then((allowed) => {
  if (!allowed) return leavePlayerPage();
  // Recheck the session instead of restoring a previous admin's results from the back-forward cache.
  window.addEventListener('pagehide', () => { document.documentElement.hidden = true; });
  window.addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
  void loadReplayTables();
  renderSite(
    <StrictMode>
      <VehicleNamesProvider><PlayerPage /></VehicleNamesProvider>
    </StrictMode>,
  );
});
