# Agevoly — nuovo modello commerciale (versione base + add-on)

Questa cartella (`C:\Users\Gabriele\progetti\AgevolyDoc`, ramo `agevolyapp-addon`) è una **copia di AgevolyApp** da cui si sta
costruendo il nuovo modello: versione base gratuita (portfolio aziende + calcolo De Minimis) e add-on a canone annuale
(1 Analisi dati aziendali: rating MCC, dimensione d'impresa, check-list DNSH; 2 Check-list documentale; 3 Simulazione SIMEST;
4 Gestione multiutente con collaboratori). Il vecchio AgevolyDoc (solo check-list) resta nella storia git: etichetta
`agevolydoc-originale` e ramo `main` su GitHub.

## Regole di lavoro
- **Tutto offline, niente pubblicazione**: nessun push, nessun deploy, nessuna modifica a `main` o al repository di AgevolyApp.
  AgevolyApp (`C:\Users\Gabriele\Il mio Drive\Agevoly\AgevolyApp`) **non si modifica**: da lì si può solo leggere.
- Firebase: progetto **dedicato `agevolydoc`** (`firebase-applet-config.json` + `.env` + service account locale, tutti ignorati
  da git tranne la config web). Mai il progetto/database di produzione di AgevolyApp. `.firebaserc` e `render.yaml` sono
  volutamente assenti (non c'è un deploy collegato).
- Database Firestore `(default)`; regole in `firestore.rules`/`storage.rules` di questa cartella (non pubblicarle senza dirlo).
- Stripe, SMTP, bucket RNA e altre chiavi di AgevolyApp non sono configurati: queste funzioni girano in modalità simulata.

## Decisioni di prodotto (da confermare dove indicato)
- Crediti/token: da eliminare (chi ha l'add-on usa il modulo senza costi per operazione). *(proposta, in attesa di conferma)*
- Add-on attivati dall'admin con scadenza annuale; Stripe ricorrente in seguito. *(proposta)*
- Base gratuita senza limiti di aziende. *(proposta)*
- Collaboratori e clienti ereditano gli add-on del consulente titolare. *(proposta)*
