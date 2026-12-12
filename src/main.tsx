import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import './index.css';

const root = createRoot(document.getElementById('root')!);

// Senza le chiavi Firebase l'SDK fallisce già all'import: l'app viene caricata solo se sono
// configurate, altrimenti si mostra cosa manca invece di una pagina bianca.
const isFirebaseConfigured = Boolean(
  import.meta.env.VITE_FIREBASE_API_KEY && import.meta.env.VITE_FIREBASE_PROJECT_ID
);

if (isFirebaseConfigured) {
  import('./App.tsx').then(({ default: App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
} else {
  root.render(
    <main className="min-h-screen bg-[#0B1522] text-slate-200 flex items-center justify-center p-4">
      <div className="max-w-md space-y-3 text-sm">
        <h1 className="text-xl font-bold text-white">AgevolyDoc non è ancora configurato</h1>
        <p>
          Copia <code className="font-mono text-[#E2B968]">.env.example</code> in{' '}
          <code className="font-mono text-[#E2B968]">.env</code>, inserisci le chiavi del progetto Firebase
          (variabili <code className="font-mono">VITE_FIREBASE_*</code>) e riavvia il server.
        </p>
      </div>
    </main>,
  );
}
