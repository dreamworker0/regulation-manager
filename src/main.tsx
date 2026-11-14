import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { installPrintLightMode } from './lib/theme';
import { installStaleChunkReload } from './lib/staleChunk';

installPrintLightMode();
installStaleChunkReload();

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <App />
    </StrictMode>,
);
