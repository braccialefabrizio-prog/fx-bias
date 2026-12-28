# Fase 5 · Filtro multifattoriale FX

**Esito del 28 dicembre 2026 — mantenere la selezione attuale.** Nella verifica a 5 sedute il filtro ha ridotto il numero di idee e il drawdown, ma la media netta è scesa da +0,0248R a +0,0101R per idea. Il vantaggio richiesto dal [protocollo](PROTOCOLLO.md) resta indimostrato. Il ramo di ricerca lascia invariati la dashboard, il registro operativo e le automazioni.

## Confronto principale

Segnali dal 2 gennaio 2024 al 16 dicembre 2026. Gli ultimi sei fixing servono per osservare anche le uscite del 24 dicembre. Sono incluse 757 sedute di segnale, di cui 578 con almeno una proposta su 28 coppie. La selezione corrente è ricostruita con le regole del modello `rates-v3.1-equilibrio`.

| Misura | Griglia attuale | Filtro multifattoriale |
|---|---:|---:|
| Proposte serali, comprese le ripetizioni | 1.214 | 679 |
| Idee entrate e chiuse | 474 | 273 |
| Idee con risultato netto positivo | 53,16% | 52,75% |
| Media netta per idea | +0,0248R | +0,0101R |
| Totale netto | +11,76R | +2,76R |
| Drawdown massimo ai fixing | 27,57R | 12,53R |
| Massimo di posizioni contemporanee | 8 | 7 |
| Sedute con esposizione ripetuta / sedute investite | 456 / 693 | 267 / 593 |
| Totale con spread e ricarico swap doppi | −3,11R | −5,95R |

1R misura la distanza iniziale dello stop di ogni idea. Il test somma rischi unitari senza reinvestimento né limite di rischio di portafoglio. Il totale in R non corrisponde a una percentuale del conto. Il drawdown misura la discesa dal massimo della curva, incluse le posizioni aperte rivalutate a ciascun fixing. Il costo dello spread viene addebitato sul primo intervallo, lo swap matura per seduta. Gli stop possono superare 1R se il fixing oltrepassa il livello.

**Differenza della media netta, filtro meno griglia, −0,0147R per idea.** I due intervalli al 95% comprendono lo zero. I dati sono compatibili sia con un peggioramento sia con un miglioramento. I registri condividono il calendario, ma una rinuncia cambia le future inversioni e le pause dopo lo stop. Le 273 idee del filtro possono quindi avere ingressi diversi.

| Blocco di fixing | Limite inferiore | Limite superiore | Repliche valide |
|---|---:|---:|---:|
| 20 | −0,1060R | +0,0705R | 5.000 |
| 60 | −0,1012R | +0,0676R | 5.000 |

Ricampionamento circolare appaiato sulle date dei segnali. Ogni blocco conserva tutte le coppie della sera, anche nelle sedute senza operazioni. Ogni replica ricalcola il rapporto tra somma dei risultati e numero di idee di ciascun registro. Seme 20261228. Il filtro supera tre condizioni su cinque. Mancano intervalli interamente positivi e un totale almeno pari al riferimento.

## Stabilità del risultato

| Periodo del segnale | Idee attuali | Somma attuale | Idee filtrate | Somma filtrata |
|---|---:|---:|---:|---:|
| 2021–2023, preliminare | 524 | −40,37R | 255 | −21,47R |
| 2024 | 128 | −1,30R | 70 | −3,30R |
| 2025 | 144 | −3,43R | 84 | −0,43R |
| 2026 fino al 16 dicembre | 202 | +16,49R | 119 | +6,49R |
| Intera ricostruzione dal 2016, periodi sopra inclusi | 1.021 | −26,68R | 539 | −16,94R |

Il risultato positivo della verifica dipende dal 2026 per entrambe le versioni. La griglia comincia ad accumulare segnali nel 2016. La prima idea che supera i requisiti storici è del 6 aprile 2020. Nell'intero archivio entrambi i registri chiudono in perdita. Con 201 idee in meno nella verifica principale, parte della riduzione del drawdown può dipendere dalla minore esposizione. A parità di rischio complessivo il confronto potrebbe cambiare.

## Cosa calcola il filtro

1. Ricostruisce 2.812 serate dal 4 gennaio 2016. Su 1.127 la griglia ha almeno un candidato operativo. Ogni sera la griglia utilizza gli esiti maturati entro quella data. Le famiglie tassi, prezzo e COT pesano una volta ciascuna quando disponibili.
2. Ordina otto valute per rendimento governativo a due anni, forza su 252 fixing e convenienza rispetto alla media storica del cambio effettivo reale BIS. Il rendimento è una proxy del carry. Il valore usa fino a 120 mesi, almeno 60, con ritardo minimo di 45 giorni. Il punteggio di una coppia sottrae il rango della quotata da quello della base.
3. Riduce i pesi degli stili che si sono mossi nello stesso senso nei 252 fixing precedenti. Servono due stili disponibili. Sulle 1.214 proposte, carry è disponibile 1.212 volte, momentum e valore 1.214 volte. Le correlazioni cambiano 93 decisioni rispetto ai pesi uguali.
4. Fa la media tra consenso delle famiglie e punteggio esterno. Per confermare la direzione originaria serve un punteggio oltre 0,5 nel verso della proposta. Il filtro può solo confermare o astenersi. Il punteggio non è una probabilità.

**Esempio storico.** Il 16 dicembre 2026 la griglia proponeva GBP/CAD long. Il voto interno era +1. I segnali carry +0,250, momentum −0,143 e valore −0,714 davano un contributo esterno di −0,186. Il punteggio combinato di +0,407 era inferiore alla soglia. Il filtro si sarebbe astenuto. Il [file dei fattori](fattori.json) distingue questo esempio dall'ultima serata disponibile del 24 dicembre, priva di candidati.

## Controlli diagnostici

Le varianti seguenti partono dalle stesse opportunità della griglia. Nei confronti a fattore singolo il singolo stile sceglie il verso e può astenersi. Le varianti descrivono il campione e non entrano nella decisione sul filtro primario.

| Variante | Idee | Media per idea | Netto | Drawdown | Costi doppi¹ |
|---|---:|---:|---:|---:|---:|
| Pesi uguali | 261 | +0,0107R | +2,78R | 16,94R | −5,66R |
| Una proposta per valuta e verso nella serata | 362 | +0,0034R | +1,23R | 16,77R | −10,11R |
| Solo direzione dei tassi | 469 | +0,0238R | +11,17R | 28,86R | −3,48R |
| Solo carry | 404 | −0,0008R | −0,32R | 28,48R | −13,34R |
| Solo momentum | 428 | −0,0462R | −19,78R | 32,77R | −33,44R |
| Solo valore | 389 | −0,0907R | −35,29R | 48,05R | −48,27R |

¹ Si raddoppiano spread e ricarico swap mantenendo invariati il differenziale dei rendimenti e le decisioni. Nella verifica principale entrambe le strategie hanno i due rendimenti disponibili per tutte le idee entrate. Sull'intero periodo il registro usa carry nullo per 12 idee della griglia e 5 del filtro.

- **Concentrazione.** Una posizione long EUR/USD e una short USD/JPY hanno la stessa esposizione corta al dollaro. Contiamo le gambe concordi tra l'ingresso incluso e l'uscita esclusa. Il 4 settembre 2026 la griglia aveva cinque posizioni lunghe sul dollaro. Il limite serale non elimina sovrapposizioni nate in giorni diversi. I conteggi non misurano il nozionale.
- **Volatilità.** Il regime è classificato alla sera del segnale. In alta volatilità le 52 idee attuali hanno sommato +6,41R e le 28 filtrate −3,71R. Il campione ridotto rende fragile un confronto per sottogruppi.
- **Valore aggiunto.** Regressione dei risultati giornalieri ai fixing sui tre registri a fattore singolo, su 761 intervalli. L'intercetta per fixing è +0,0377R per la griglia (IC 95% da −0,0111 a +0,0866) e +0,0275R per il filtro (da −0,0050 a +0,0599). Errori standard Newey–West a 20 ritardi. L'analisi è condizionata alla griglia e a portafogli con esposizioni diverse. Entrambi gli intervalli includono zero.

## Limiti

Il simulatore usa l'ingresso al fixing successivo, lo stop a 1,5 volte il movimento assoluto medio sulle cinque sedute, le inversioni e la pausa del registro originale. La verifica misura la selezione della bias tenuta fino alle uscite del registro. L'esecuzione discrezionale AMT, il percorso intraday, i prezzi realmente negoziabili e lo slippage restano fuori dal confronto. La pubblicazione delle osservazioni storiche è in parte ricostruita. Le revisioni precedenti al primo scarico potrebbero essere ignote. Lo storico era già disponibile durante lo sviluppo del motore. Servono dati futuri per una verifica indipendente.

## Riproduzione

Dalla radice del progetto con dipendenze installate e Node.js 22 o successivo. Sulla versione in archivio il test è stato eseguito con Node.js 24.

```sh
node --test tests/*.test.js research/fase5/*.test.mjs
node tools/check-replay.mjs 2021-08-16 2024-03-15 2026-12-23
node --max-old-space-size=4200 research/fase5/run.mjs
```

Il comando finale legge i dati locali e rigenera soltanto [risultati.json](risultati.json), [curva.csv](curva.csv) e [fattori.json](fattori.json) in questa cartella. Per esportare anche il dettaglio delle serate e delle idee usare l'opzione `--audit` e indirizzare lo standard output a un file JSONL esterno alla cartella del progetto. I messaggi di avanzamento sono sullo standard error.

- [baseline.mjs](baseline.mjs) ricostruisce la selezione corrente con il motore del progetto.
- [factors.mjs](factors.mjs) calcola ranghi, voti, pesi e direzioni.
- [evaluate.mjs](evaluate.mjs) riusa il registro ufficiale per ogni scenario e riconcilia la curva ai fixing.
- [stats.mjs](stats.mjs) esegue il ricampionamento, la regressione e il controllo dei criteri.

L'esperimento usa regole di ricerca proprie. Le idee di classificazione per stile e di combinazione dei segnali sono ispirate alle letture sulle valute e sul trading sistematico. Nessun parametro è presentato come replica di una strategia editoriale.
