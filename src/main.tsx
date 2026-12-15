import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
// Prima di tutto: le scritture nel localStorage non devono mai bloccare la pagina.
import './utils/safeStorage';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
