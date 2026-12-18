# Bias FX G10 · Easy Finance

Generatore automatico di bias swing sulle 28 coppie G10. Il segnale di base usa solo i **differenziali dei tassi attesi**; macro, COT, retail e regime spiegano o mettono in dubbio la tesi senza pesi numerici. Un job GitHub scarica i dati ogni sera, calcola, valida con un backtest walk-forward e pubblica la dashboard su GitHub Pages.

## Fase 4 · uso quotidiano

[Watchlist e AMT](https://braccialefabrizio-prog.github.io/fx-bias/#watchlist) raggruppa le 28 coppie per stato. Le operative superano i filtri storici e richiedono dati sui tassi utilizzabili. Le idee in watchlist, le dislocazioni e le coppie da evitare riportano il motivo della classificazione. Il regime macro riassume gli indizi disponibili ed è descrittivo. La scheda della coppia mostra anche l’ultima data comune per lo spread biennale. I dati in ritardo restano visibili come contesto.

Le **5 sedute** sono l’orizzonte delle nuove idee ufficiali. Le **20 sedute** restano nel contesto e nella ricerca. Le vecchie idee restano nel registro. L’anteprima pomeridiana non apre posizioni. Con il fixing della giornata e dopo il limite delle 22 di Roma, il processo congela l’edizione serale una sola volta. L’inversione osservata la sera può chiudere una posizione dal fixing successivo. Lo stop è verificato ai fixing, con possibili superamenti della soglia. Tutte le operazioni sono simulate.

### Lettura AMT

Il profilo usa la precedente giornata feriale UTC, almeno 80 barre M15 valide con volume bid Dukascopy positivo e 40 fasce. Il volume è ripartito sul range della barra. Dal POC l’area si amplia fino a includerne almeno il 70%. È una stima relativa a questo feed. Le soglie sono in `config/model.json`. I livelli CSV aggiornati negli ultimi cinque giorni hanno precedenza.

Un rientro dalla VAL o dalla VAH richiede due chiusure dentro l’area e un engulfing o una rottura delle quattro barre precedenti. Il raggiungimento del POC, una chiusura fuori dall’area o una discontinuità fra barre annullano il setup. Le barre incomplete sono escluse. In assenza di dati affidabili la conferma manca. Il controllo finale sul grafico rimane manuale. Nessun ordine viene trasmesso.

### Risultati e ricerca

La [pagina Ricerca](https://braccialefabrizio-prog.github.io/fx-bias/#ricerca) confronta bias tassi, AMT, AMT concorde e AMT contrario. Gli ultimi due campioni sono sottoinsiemi dei segnali AMT e richiedono un bias direzionale. Il diario `data/observations` conserva anche i candidati esclusi con i motivi. `data/research-ledger.json` misura i risultati per versione, anno e regime a partire dalla prima chiusura della fase. Non viene ricostruito retroattivamente un profilo AMT mancante.

Si simula una posizione per coppia, metodo e orizzonte alla volta, ingresso al fixing successivo, stop a 1,5 range, uscita allo stop o a scadenza, spread e swap stimati. R è la distanza iniziale dallo stop. MAE e MFE usano i fixing. Il drawdown aggrega i risultati chiusi per giornata. Il confronto selezionate/escluse usa le stesse uscite per entrambe, senza inversioni, e può differire dalla pagella ufficiale. Le esposizioni su più cross possono essere correlate.

Il modello beta-binomiale sperimentale usa la frequenza della strategia, il regime della griglia, le valute comuni e lo storico della coppia. La verifica annuale confronta l’errore di Brier con la frequenza della sola strategia, usando solo esiti già chiusi all’inizio di ogni anno. Queste stime non condizionano le scelte operative. In [Validazione](https://braccialefabrizio-prog.github.io/fx-bias/#validazione) il campione delle idee simulate è distinto da quello di tutti i segnali della griglia.

### Riprodurre la calibrazione al 17 dicembre 2026

Per riprodurre le stime serve lo stesso archivio di input. Gli aggiornamenti successivi possono modificare la copertura. I dati storici caricati in blocco usano calendari di pubblicazione stimati. Le festività e le revisioni precedenti alla raccolta dal vivo possono restare imprecise.

```sh
npm ci
npm test
mkdir -p /tmp/fx-ricerca
node tools/reconstruct.mjs decide --from 2017-01-01 --to 2026-12-17 --out /tmp/fx-ricerca/all.jsonl
node tools/reconstruct.mjs ledger --in /tmp/fx-ricerca/all.jsonl --out /tmp/fx-ricerca/ideas.json
node tools/calibrate.mjs fit --ideas /tmp/fx-ricerca/ideas.json --out /tmp/fx-ricerca/calibration.json
node tools/check-replay.mjs 2022-10-12 2024-03-15 2026-12-17 --decisions /tmp/fx-ricerca/all.jsonl
```

## Come funziona

```
GitHub Actions (ogni sera alle 22:45, ora di Roma, a ogni CSV o report caricato)
  → import CSV da data/imports/          (src/imports.js)
  → download fonti ufficiali              (src/sources.js)
  → archivio punto-nel-tempo in data/     (src/store.js)
  → motore tassi + contesto + scheda      (src/engine.js)
  → backtest walk-forward                 (src/backtest.js)
  → JSON in site/data/ → branch gh-pages  (site/)
```

## Messa in funzione

1. Crea un repository su GitHub e carica questa cartella (oppure lascia che lo faccia Claude dopo aver collegato GitHub).
2. Il job salva i file della dashboard sul branch `gh-pages`. Per attivare il sito pubblico seleziona **Settings → Pages → Source → GitHub Actions**, poi esegui il workflow. Ogni aggiornamento successivo pubblica la nuova dashboard.
3. Facoltativo, in **Settings → Secrets and variables → Actions**:
   - `FRED_API_KEY`: chiave gratuita FRED (senza, si usa il CSV pubblico di FRED);
   - `MYFXBOOK_EMAIL`, `MYFXBOOK_PASSWORD`: abilitano il sentiment retail tramite l'API Myfxbook.
4. **Actions → Aggiorna bias FX → Run workflow.** Il primo run scarica lo storico dal 2015 e scrive l'esito di ogni fonte in *Fonti e dati*.

GitHub Pages è pubblico se il repository è pubblico. Per una dashboard privata serve un piano GitHub che consenta Pages su repository privati.

## Fonti

| Dato | Fonte | Stato della verifica |
|---|---|---|
| Cambi giornalieri (28 coppie) | BCE, tassi di riferimento delle 16:00 CET | formato documentato, da confermare al primo run |
| 2y USD | FRED `DGS2` | letto live il 28/11/2026 |
| 2y EUR | BCE, curva AAA area euro 2 anni (proxy Bund) | formato documentato |
| 2y GBP | Bank of England, curva nominale spot dei gilt a 2 anni | formato documentato |
| 2y JPY | Ministero delle Finanze giapponese | letto live |
| 2y CHF | SNB data portal | formato documentato |
| 2y CAD | Bank of Canada Valet | letto live |
| 2y AUD | RBA tabella F2 | formato documentato |
| 2y NZD | RBNZ B2 Daily close, INM.DG102.NZZCF | formato documentato |
| COT | CFTC Legacy Futures Only, non-commercial (USD = Dollar Index, proxy) | letto live |
| Calendario e consenso | Forex Factory (consenso e precedente, non l'effettivo) | letto live |
| Retail | Myfxbook (API con credenziali) | pagina pubblica letta live; API da credenziali |
| S&P 500, VIX, WTI | FRED | formato documentato |
| **Curve OIS / futures sui tassi** | nessuna fonte gratuita → **import CSV** `ois` | — |
| Effettivi macro e revisioni | Feed macro e CSV `macro_releases` | secondo copertura |
| Livelli AMT (VAH, VAL, POC) | Dukascopy M15 o CSV `amt_levels` | verifica sul grafico |
| Metalli industriali | Dukascopy o CSV `commodities` (serie `COPPER`) | contesto |

Qualunque fonte che fallisce compare in rosso in *Fonti e dati* con l'alternativa CSV. Le coppie senza tassi coerenti per entrambe le valute risultano "Dati insufficienti".

## Report istituzionali

I report entrano come file JSON in `data/reports/` (uno per report): banca, serie, data, link, momento della lettura, idee di trade (coppia, direzione, stato dichiarato nuova/confermata/chiusa, livelli se indicati, orizzonte), view per valuta e tesi riformulate, ciascuna con il proprio orizzonte ("non dichiarato" se il report non lo indica). Il job li valida, scarta i malformati e li unisce senza duplicati (chiave banca|serie|data).

La lettura è un'attività programmata di Claude ogni sabato: apre la pagina pubblica del FX Weekly MUFG (rispettando robots.txt, niente PDF riservati), riformula il contenuto e scrive il file nel repository; il push avvia il job. Nella scheda della coppia: cosa dice la banca, se l'idea è nuova o confermata e da quando, e dove tassi e COT divergono.

## Moduli Unit-of-Risk (da *The Global Macro Edge*, J. Netto)

Aggiunti in `src/uor.js` dalla versione `rates-v1.2-uor`. **Non cambiano il segnale sui tassi**: aggiungono conferme, dubbi e uno score per coppia. Le soglie sono in `config/model.json` → `uor` e vanno verificate nel backtest.

- **Flussi (Roney Ratio, Netto Number):** variazione del cambio a 5 e 20 sedute in multipli del range medio (variazione assoluta media su h sedute nell'ultimo anno; con i soli fixing BCE sostituisce l'ATR del libro). Il Netto Number divide la variazione per la media tra escursione contraria e range medio. Flussi contrari alla tesi finiscono tra i dubbi.
- **Forza delle valute:** media del Roney delle 7 coppie di ogni valuta, in classifica.
- **Regime:** per coppia trend / range / misto e volatilità bassa / normale / alta (percentile a 3 anni); globale risk-on / neutrale / risk-off da VIX, S&P 500 e correlazione AUDJPY–S&P; test dei rifugi (JPY e CHF si apprezzano nei giorni di forte calo dell'S&P?).
- **COT per estremi e inversioni:** z del netto/OI su 3 anni e variazione a 4 settimane: estremo che si estende, estremo che gira, neutrale che si muove.
- **Driver scollegato:** correlazione cambio–differenziale a 20 sedute contro quella a 100.
- **Score 1-100 (griglia del backtest):** per ogni segnale direzionale storico si calcola il Netto Number realizzato e quello della direzione opposta sugli stessi periodi. L'edge è la differenza (zero = nessuna abilità; la sola media del Netto è positiva anche per segnali casuali). La media per coppia × orizzonte × regime, sulla scala del libro, è lo score della sera. `*` = regime senza almeno `gridMinSignals` segnali, si usa la media della coppia.

## Quadro dei bias, scenari ed eventi

- **Bias di oggi** (in cima alla Classifica): una scheda per ogni coppia con bias, con direzione, convinzione (alta, media, bassa) e i fattori che la compongono (+ a favore, − contro): flussi, edge storico, altro orizzonte, banche, pricing, driver, regime, evento chiave nella finestra a 5 sedute. Calcolo in `src/quadro.js`.
- **Livelli in prezzo**: conferma e messa in dubbio a un range medio a 5 sedute dal fixing più recente.
- **Scenari**: per gli eventi ad alto impatto della settimana, cosa fa alla tesi un dato sopra o sotto il consenso.
- **Giro intraday**: lun-ven alle 16:30 (Roma), dopo il fixing BCE. Aggiorna la dashboard ma non registra i segnali, che restano quelli del giro serale.

## Strategy Grid: la strategia con più edge per coppia

Il backtest misura sette strategie con le stesse regole (entrata al fixing successivo, uscita dopo h sedute, Netto Number contro la direzione opposta, **al netto di spread e swap** sul segnale, parametri in `config/model.json` → `costs`): **tassi** (proxy 2y o OIS), **flussi** (segue il Roney a 20 sedute oltre 1), **ritorno alla media** (solo 5 sedute, regime di range), **shock dei tassi** (salto del differenziale oltre 2,5σ in un giorno con il cambio nello stesso verso: le sorprese delle banche centrali si seguono), **dislocazione dai driver** (regressione a 60 sedute del cambio sul differenziale tassi disponibile all’ora del segnale; S&P 500, petrolio e oro si possono aggiungere con `dislocExtraDrivers: true`, nel confronto storico 2016–2026 l’aggiunta di questi driver ha ridotto l’edge aggregato; se negli ultimi 10 giorni il cambio si stacca oltre 2 range medi dal prezzo implicito e i driver non sono in conflitto, si punta al rientro) e **COT da seguire** (flusso nuovo degli speculativi in 4 settimane). Ogni sera, per coppia e orizzonte, il Quadro mostra la strategia con lo score più alto nel regime attuale tra quelle **robuste**: edge positivo su tutte le coppie nello stesso regime, edge positivo anche negli anni recenti (`recentFrom`, dal 2021) e almeno `minSignalsOperativo` segnali. Sotto `minScoreOperativo` la coppia è "non operativa". La griglia è calcolata su tutto lo storico disponibile: è il passato usato per decidere oggi, non una stima fuori campione dell'edge futuro.

### Stelle e avvisi

La convinzione è a stelle: un ramo a favore vale una stella, un ramo contro ne toglie una. I rami sono fondamentali (tassi, banche, pricing vs banche), prezzo e cross-asset (flussi, trend, dislocazione, legame con i tassi), posizionamento (COT affollato o flusso nuovo) ed edge storico (score ≥ 51). Un evento chiave nella finestra toglie una stella. Massimo 4: la quinta è la lettura del grafico del trader. Gli avvisi segnalano "compra la voce, vendi il fatto" (prossima mossa prezzata ≥ 80% e cambio già mosso di oltre un range a 20 sedute nel verso della tesi) e la divergenza tra sentiment retail e posizionamento COT (solo con dati retail caricati).

## Dove cambiare finestre e soglie

`config/model.json`:

- `horizons`: orizzonti in sedute (5 e 20);
- `volWindow` e `minVolObs`: finestra della deviazione standard (252) e minimo di osservazioni;
- `thresholds`: soglie di z (+0,5 / −0,5);
- `rateMethods.allowProxy`: abilita o disabilita la proxy a 2 anni;
- `cot`, `retail`, `macro`, `regime`: percentili, soglie di sbilanciamento, finestre.

Quando cambi un parametro, aggiorna `version`: i segnali registrati restano attribuiti alla versione che li ha prodotti.

## Import CSV

Modelli in `templates/` e nella pagina *Import CSV*, che controlla unità e formato con un'anteprima. Il file controllato va caricato in `data/imports/`: il job parte da solo, acquisisce il file e lo sposta in `data/imports/processed/`.

## Tracciabilità e validazione

- Ogni osservazione conserva fonte, unità, data, momento di disponibilità (UTC), ultimo aggiornamento ed eventuali revisioni con la data in cui sono state viste.
- Ogni run aggiunge i segnali a `data/signals/AAAA-MM.jsonl`, con timestamp, versione del modello, metodo e valori dei tassi usati.
- Il backtest usa solo dati disponibili all'istante di ogni segnale (22:00 Roma), entra al fixing BCE successivo e valuta esiti non sovrapposti. Confronta solo tassi, + COT, + retail e + macro, un fattore alla volta, per metodo, coppia e orizzonte.

## Comandi

```
npm test          # test di accettazione e parser
npm run update    # percorso completo con download
npm run offline   # ricalcolo senza download
npm run demo      # dati SINTETICI in demo-data/ per provare la dashboard
```

## Oro e reazione ai dati macro

L’oro di Londra in USD per oncia troy proviene dalla serie BCRP `PD04704XD` (fonte Reuters). Il primo scarico richiede gli anni dal 2016 in JSON e usa il CSV ufficiale BCRP se un intervallo fallisce. In seguito il job rilegge gli ultimi 30 giorni. La pagina Fonti mostra l’ultima quotazione disponibile. Si può anche importare `GOLD` con il CSV commodities. L’oro entra nel regime di AUD e CHF. La dislocazione delle coppie AUD usa anche l’oro quando `uor.dislocExtraDrivers` è impostato su `true`.

La dislocazione e il regime usano per ogni seduta l’ultimo valore noto all’ora del segnale. La sera il limite è alle 22 di Roma, nell’anteprima è l’ora del calcolo se precedente. S&P 500, WTI, rame, oro e VIX usano lo stesso allineamento, con revisioni ammesse dalla loro prima lettura e un’età massima configurabile di sette giorni di calendario. L’archivio iniziale FRED usa i ritardi registrati nelle serie. Per l’oro storico la data di prima pubblicazione viene stimata a fine giornata di Lima dopo tre giorni dal lunedì al venerdì, o alla prima lettura effettiva se già disponibile. Per le nuove quotazioni conta la prima lettura e per il CSV commodities l’ora di importazione.

Il motore misura il movimento della valuta tra il fixing BCE prima dell’annuncio e il successivo, appena pubblicato, sulle coppie con quotazioni valide. La finestra può comprendere un fine settimana. Gli annunci simultanei della stessa valuta generano al massimo un avviso. Sorprese di tono opposto sopprimono l’avviso. Con tono concorde occorrono un movimento contrario di almeno mezzo range e una sorpresa di almeno una deviazione standard se calcolabile. Prima di sei osservazioni precedenti si usa il segno della sorpresa grezza.

## Fase 1: registro idee, COT TFF, fine mese

**Registro idee** (`src/ideas.js`, pagina Idee). Ogni coppia che diventa operativa nel Quadro apre un'idea con regole fisse: ingresso al fixing successivo al segnale, invalidazione a `ideas.stopRange` range medi a h sedute, uscita a h sedute o all'invalidazione (controllata ai fixing), spread e ricarico swap sottratti. Il risultato è in R. Un'idea ritirata dalla griglia resta valutata con le sue regole; dopo uno stop non si riapre un'idea nello stesso verso per h sedute. Il registro (`data/ideas.json`) si aggiorna solo con il fixing ufficiale della sera. La pagella raggruppa le idee chiuse per stelle, strategia, orizzonte, ramo della checklist e avviso: è il track record fuori campione da usare per correggere i pesi. Ogni idea ha un testo pronto da copiare.

**COT TFF** (CFTC Traders in Financial Futures). Separa hedge fund e CTA (leveraged funds) dagli asset manager. Il ramo posizionamento usa il TFF quando c'è: hedge fund oltre il 90° percentile nel nostro verso = contro; hedge fund o asset manager che aumentano di almeno `uor.tffNewFlow` punti di OI in 4 settimane nel nostro verso = a favore. Senza TFF resta il Legacy.

**Ribilanciamento di fine mese** (`monthEnd`). Nelle ultime 4 sedute del mese, se il rendimento del mese dell'S&P 500 (solo chiusure già pubblicate) supera 1σ, il modello si aspetta vendite di dollari dopo un mese forte e acquisti dopo un mese debole. Sul paniere USD, 2016-2026: circa 7 casi su 10 nel verso atteso, +0,2/0,3% medio, una trentina di mesi. Entra come fattore nel ramo prezzo e come avviso solo sulle coppie con USD, e le statistiche si ricalcolano a ogni run.

## Tassi a breve (metodo "ois")

Il codice `ois` indica un tasso a breve. Per GBP usa la curva SONIA, per USD, EUR, JPY, CHF e NZD una scadenza governativa di circa un anno, se disponibile. Per CAD e AUD si ricorre al biennale. I tassi a breve richiedono entrambe le valute della coppia sullo stesso metodo. I CSV manuali sono utilizzabili dal momento dell’importazione o dalla successiva data di disponibilità dichiarata.

- **AUD** usa la tabella F2 della RBA. Dal 29 dicembre 2023 si applica il calendario ordinario del venerdì alle 14 di Sydney per le osservazioni fino al mercoledì. Il primo scarico effettivo limita l’uso in tempo reale.
- **CHF** prova i cubi SNB e il CSV giornaliero. La pubblicazione mensile conserva il proprio ritardo. I dati più vecchi di quattro giorni di calendario non alimentano il segnale giornaliero.
- **NZD** tenta il download RBNZ B2. Se il server lo rifiuta si può inserire `hb2-daily-close.xlsx` in `data/imports`. Il processo ricava le scadenze a uno e due anni.
- **Riserva facoltativa** in `config/sources.json`. `reserve2y.url` accetta un CSV HTTPS pubblico conforme a `templates/yields_2y.csv`. `reserve2y.sources` contiene i nomi esatti dei fornitori ammessi. Lasciare vuoto se manca un feed autorizzato. Il recupero automatico integra solo date recenti mancanti per AUD, CHF e NZD, a partire dall’istante di download. Il repository è pubblico, evitare credenziali o dati con restrizioni di ridistribuzione.

## Fase 2: lettura serale, sorprese macro, materie prime

**Lettura serale** (`src/macrocb.js`, `tools/macro-cb-export.mjs`). Un'attività programmata dei giorni feriali (22:20) legge dalle fonti ufficiali gli effettivi dei dati ad alto impatto del giorno e i documenti delle 8 banche centrali (decisioni, comunicati, conferenze, verbali, discorsi del governatore), con tono da −2 a +2 su scala fissa. Lo script abbina a ogni dato il consenso archiviato **prima** dell'annuncio (`data/events.json`, mai quello scritto dall'attività), rifiuta fonti non ufficiali e record incompleti e scrive `macro_cb_pubblico_AAAAMMGG-HHMM.json` nella cartella Drive pubblica. Il sito lo importa: gli effettivi entrano nell'archivio macro (sorprese, reazione intraday), il tono va nella scheda coppia; un cambio di tono negli ultimi 7 giorni compare come avviso e il registro idee ne misura l'effetto.

**Indice di sorpresa per valuta**: media delle sorprese degli ultimi 90 giorni, peso dimezzato ogni 30 giorni, in σ quando l'indicatore ha almeno 6 uscite storiche, altrimenti solo il segno. Positivo = dati migliori delle attese. Solo contesto.

**Materie prime per valuta**: CAD (petrolio 80%, rame 20%), AUD (rame 60%, oro 40%), NZD (rame e oro). Solo contesto: nel backtest 2016-2026 né il momentum né il divario materie prime/valuta hanno anticipato le valute.
