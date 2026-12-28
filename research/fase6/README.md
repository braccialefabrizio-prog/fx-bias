# Fase 6 · Bias FX e ingressi AMT

**Decisione del 28 dicembre 2026. La griglia operativa rimane invariata.** L'ingresso anticipato a 15 minuti ha aumentato la frequenza di esiti positivi, ma non ha migliorato il risultato netto per opportunità. Le regole di questa verifica sono disponibili nel [protocollo](PROTOCOLLO.md) definito prima del calcolo dei risultati AMT.

## Che cosa cambia aspettando il segnale

Sul campione verificabile di 473 opportunità, 108 hanno generato un ingresso concorde con la bias. Le altre 365 sono rimaste senza conferma. La loro somma al fixing sarebbe stata +5,72R. Mantenere le 108 idee confermate e passare dal fixing al prezzo M15 ha ridotto il totale di altri 3,61R.

| Misura | Griglia al fixing | Conferma AMT, ingresso al fixing | Conferma AMT, ingresso M15 |
|---|---:|---:|---:|
| Ingressi | 473 | 108 | 108 |
| Esiti positivi | 252 | 66 | 67 |
| Percentuale positiva sugli ingressi | 53,28% | 61,11% | 62,04% |
| Risultato netto | +12,11R | +6,39R | +2,78R |
| Media netta per ingresso | +0,0256R | +0,0592R | +0,0257R |
| Media netta per opportunità, rinunce incluse | +0,0256R | +0,0135R | +0,0059R |
| Drawdown massimo ai fixing | 27,57R | 8,82R | 12,07R |
| Uscite per stop | 59 | 14 | 19 |
| Spread e ricarico swap doppi | −2,74R | +2,66R | −0,79R |

**Perché un'operazione vincente in più ha reso meno?** Sulle stesse 108 idee il guadagno medio dei casi positivi passa da +0,573R al fixing a +0,576R con ingresso M15. La perdita media passa da −0,748R a −0,874R. In sei casi il nuovo prezzo causa uno stop invece della scadenza o dell'inversione e in un caso evita lo stop. Le differenze di prezzo sono favorevoli nel risultato netto di 54 operazioni, sfavorevoli in 51 e ininfluenti al centesimo in 3.

1R è il rischio iniziale di un'idea, calcolato con la distanza percentuale dello stop del registro. Il test somma rischi unitari senza reinvestimento. La curva non equivale al rendimento percentuale di un conto. Le posizioni aperte sono rivalutate ai fixing. La riduzione del drawdown risente anche dei minori ingressi.

## I quattro scenari

| Scenario | Casi | % positiva M15 | Stesse idee al fixing | Ingressi M15 | Differenza |
|---|---:|---:|---:|---:|---:|
| Rifiuto interno di VAL o VAH | 51 | 64,71% | +7,51R | +8,28R | +0,77R |
| Falsa rottura e rientro | 15 | 46,67% | +0,06R | −4,31R | −4,37R |
| Accettazione esterna e retest | 42 | 64,29% | −1,18R | −1,19R | −0,01R |
| Nessun ingresso | 365 | — | +5,72R | 0,00R | −5,72R |

Il rifiuto interno è l'unico gruppo positivo sia come risultato complessivo M15 sia come differenza sul fixing. Dei +8,28R osservati, +7,51R erano già presenti entrando al fixing. Il campione di 51 casi è esplorativo. Scegliere quel solo gruppo dopo aver visto i risultati richiederebbe una verifica indipendente.

Il motore annota l'accumulo di volume vicino al bordo, il POC del profilo corrente per i rientri e il POC dell'equilibrio precedente per le prosecuzioni quando è ancora in direzione utile. Per queste ultime il POC precedente è risultato utilizzabile in 10 casi su 42. Sui 51 rifiuti interni il POC è stato toccato per primo in 24 casi, il bordo in 26 e il percorso è incompleto in un caso. La rilevazione delle barriere termina alle 13 di Roma del giorno di uscita. Se la stessa barra tocca entrambi i livelli il caso è ambiguo. Questa diagnostica non decide le uscite.

## Verifica statistica

Il confronto principale sottrae il risultato della griglia da quello dell'ingresso M15. Un'astensione vale zero. I blocchi ricampionano date di segnale intere, comprese le serate vuote e tutte le coppie della stessa sera. Il calcolo usa 5.000 repliche per ciascuna dimensione di blocco e il seme 20261228.

| Confronto | Differenza media | IC 95% con blocchi di 20 fixing | IC 95% con blocchi di 60 fixing |
|---|---:|---:|---:|
| Tutte le 473 opportunità coperte | −0,0197R | da −0,0864 a +0,0489R | da −0,0817 a +0,0394R |
| Solo i 108 ingressi concordi | −0,0334R | da −0,1040 a +0,0323R | da −0,0991 a +0,0250R |

Gli intervalli comprendono lo zero. Copertura, numero di ingressi e drawdown rispettano le soglie. I due criteri rimanenti falliscono perché l'incertezza statistica comprende valori negativi e l'esecuzione M15 è in perdita a costi maggiorati.

| Anno del segnale | Casi coperti | Ingressi AMT | Griglia | AMT al fixing | AMT a 15 minuti |
|---|---:|---:|---:|---:|---:|
| 2024 | 128 | 31 | −1,30R | −2,25R | −3,61R |
| 2025 | 144 | 27 | −3,43R | +4,65R | +3,56R |
| 2026 fino al 16 dicembre | 201 | 50 | +16,84R | +3,99R | +2,83R |

## Provenienza e limiti

- La ricostruzione delle 28 coppie della griglia ha generato 474 idee su 20 coppie in 757 sedute di segnale dal 2 gennaio 2024 al 16 dicembre 2026. Gli ultimi sei fixing completano le uscite fino al 24 dicembre. Il registro a cinque sedute coincide per prezzo d'ingresso, giorno e motivo di uscita e R netti con il motore della [Fase 5](../fase5/README.md).
- L'archivio contiene 558.520 barre bid M15 Dukascopy in 134 blocchi. Si scaricano le finestre richieste dalle idee e le sedute per i profili, senza presupporre uno storico continuo su tutti i cambi. Il volume bid del singolo fornitore e la ripartizione tra le fasce di prezzo sono approssimazioni. Alle 14:15 di Roma lo scarto assoluto mediano tra apertura M15 e fixing è di 1,54 punti base sui 474 casi. Questo confronto serve soltanto a controllare la fonte.
- Sulla proposta GBP/NZD del 20 aprile 2026 manca la barra delle 21:30 UTC, assente anche nei dati al minuto. L'idea è esclusa dal confronto principale. Valeva −0,35R nel registro. Ripristinandola nel riferimento e restando fuori in assenza di dati si ottengono +11,76R su 474 idee per la griglia e +2,78R per l'AMT.
- Il profilo usa solo sedute già concluse all'inizio della giornata della bias e conserva gli ultimi equilibri senza sovrapposizioni. Si scarta una seduta con meno di 80 barre valide. Nella seduta del fixing successivo la ricerca parte alle 17:15 di New York del giorno precedente e comunque dopo la pubblicazione serale. L'ultima apertura utile precede le 13:00 di Roma. Il prezzo di ingresso viene letto solo dopo la chiusura della conferma.
- Il calendario delle opportunità è congelato. I tre percorsi condividono rischio, scadenze e inversioni della griglia. Un ingresso differente può cambiare lo stop dal primo fixing successivo. Non si apre una nuova idea al posto di un'occasione saltata. Il test non simula un portafoglio autonomo con nuove pause dopo stop.
- Il prezzo di apertura della barra successiva è una stima. Gli stop sono controllati ai fixing, esclusi stop intrabar, spread variabili, slippage e latenza di esecuzione. La conferma della bias è storica e non riproduce decisioni discrezionali. Le regole AMT sono ipotesi quantitative di ricerca.

## Come riprodurre lo studio

Usare Node.js 22 o successivo e le dipendenze del progetto. Dalla radice del ramo di ricerca eseguire in una shell Bash i comandi seguenti.

```sh
npm ci
node --test tests/*.test.js research/fase5/*.test.mjs research/fase6/*.test.mjs
node --max-old-space-size=4200 research/fase6/run.mjs --archive "$HOME/fx-bias-m15" --collect
```

Il terzo comando scarica i blocchi locali mancanti e riprende una raccolta interrotta. Senza `--collect` usa esclusivamente l'archivio locale già completo. L'opzione `--audit` invia sullo standard output una riga JSON per idea con profili, conferma, livelli, prezzi ed esiti. I messaggi di avanzamento usano lo standard error. Per esempio, a raccolta completata si può esportare il dettaglio così.

```sh
node --max-old-space-size=4200 research/fase6/run.mjs --archive "$HOME/fx-bias-m15" --audit > "$HOME/fx-bias-amt.jsonl"
```

I file con le barre grezze restano locali. Il manifest consente di confrontare le impronte delle serie normalizzate in caso di revisioni del fornitore. Il programma interrompe il test se la griglia non riproduce la numerosità e il risultato del campione fissato. I comandi rigenerano i quattro file seguenti nel ramo di ricerca. Non aggiornano il sito, i file del registro o le automazioni.

- [risultati.json](risultati.json) contiene numeri, intervalli e criteri.
- [idee.csv](idee.csv) elenca le 474 decisioni. `dir` vale 1 per long e −1 per short. Gli orari sono UTC. `unavailable` segnala dati mancanti. `no_trade` identifica una finestra osservata senza ingresso.
- [curva.csv](curva.csv) contiene i risultati cumulati ai fixing delle tre varianti sul campione comune.
- [archivio.csv](archivio.csv) elenca coppia, intervallo con fine esclusa, numero di barre e impronta SHA-256 di ciascun blocco.

Il codice è separato in [raccolta](archive.mjs), [ricostruzione del registro](cohort.mjs), [riconoscimento degli scenari](auction.mjs), [verifica statistica](study.mjs) e [avvio](run.mjs).
