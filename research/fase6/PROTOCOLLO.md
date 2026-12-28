# Fase 6 · Protocollo del confronto bias e AMT

28 dicembre 2026. Versione 1, definita prima di calcolare gli esiti AMT. Base di ricerca `18450bedd5113d3ec595459e924c70a5a721fd7a`. I risultati della griglia sono già noti. Questa è una verifica storica, da confermare su dati futuri. Nessun aggiornamento del generatore in produzione.

## Domanda

A rischio iniziale di 1R per idea, l'attesa di un segnale AMT concorde migliora il risultato netto per opportunità della griglia a cinque sedute? Congeliamo le 474 idee effettivamente aperte dal registro simulato dal 2 gennaio 2024 al 16 dicembre 2026. La griglia decide il cambio, il verso e il calendario delle opportunità. Il filtro può solo entrare nello stesso verso oppure astenersi. Nessun rimpiazzo delle occasioni scartate, nessuna nuova ricerca di parametri.

## Dati e orari

- Barre Dukascopy bid a 15 minuti con volume. Il volume è una proxy del singolo flusso. Il profilo usa la distribuzione stimata per prezzo già presente nel progetto, 40 fasce, obiettivo minimo del 70% del volume. Le soglie sono ipotesi di ricerca.
- Congelare i livelli sulle sedute di New York già concluse **prima dell'inizio della seduta del segnale**. Stessa convenzione del profilo serale. Riconoscere l'equilibrio su 16 giorni di calendario, massimo 10 sedute, almeno 80 barre valide per seduta. Usare l'ultima seduta se isolata. Cercare anche un equilibrio precedente distinto entro lo storico scaricato. Scartare profili vecchi oltre cinque giorni, incompleti o degeneri.
- Osservare la seduta del fixing successivo, dalle 17:15 di New York del giorno di calendario precedente, comunque dopo la pubblicazione serale della bias, fino alle 13:00 di Roma. Nessuna conferma al mattino precedente la bias. Date dei fixing, fine settimana e cambi d'ora gestiti dal calendario del progetto e dai fusi locali.
- Per ogni conferma usare solo barre già concluse. Stimare l'ingresso all'apertura della barra seguente prima delle 13:00. Richiedere continuità M15 fino all'ingresso o alla fine della finestra. Separare le lacune di dati dall'astensione. La conferma è operativa solo se il prezzo d'apertura è ancora dal lato corretto del livello e, nei rientri, il POC è ancora davanti.

## Scenari

Il verso long è descritto sotto. Il verso short è simmetrico. Le ampiezze percentuali si riferiscono alla distanza fra VAH e VAL. Volumi relativi alla mediana delle 20 barre valide precedenti. Il primo segnale eseguibile prevale.

1. **Rifiuto interno (Reversal)**. Il prezzo avvicina la VAL dall'interno, fino al 10% dell'ampiezza, senza violarla. Due chiusure consecutive interne e conferma con engulfing o superamento dei massimi delle quattro barre precedenti. Al massimo quattro barre dopo il test, senza avere già raggiunto il POC.
2. **Falsa rottura (Failed Auction)**. Violazione della VAL con volume sotto la mediana. Rientro entro tre barre, due chiusure interne consecutive e la stessa conferma di prezzo entro quattro barre dal rientro. Il POC deve essere ancora da raggiungere. Una semplice violazione non diventa un rifiuto interno sulla stessa barra.
3. **Prosecuzione (Continuation)**. Quattro chiusure consecutive sopra la VAH, almeno una con volume pari o superiore a 1,5 volte la propria mediana storica. Nelle otto barre successive serve un ritorno entro il 10% dell'ampiezza dalla VAH e una chiusura rialzista ancora esterna. Il rientro nel valore invalida l'accettazione. Annotare l'accumulo precedente al bordo e il POC dell'equilibrio precedente, se nella direzione del movimento.
4. **Nessun ingresso (No Trade)**. Nessuna conferma concorde ed eseguibile entro il termine. Le informazioni mancanti hanno una categoria separata.

L'accumulo è un indicatore descrittivo. Almeno quattro delle otto chiusure precedenti vicino al bordo, entro il 10% dell'ampiezza, con volume medio delle barre vicine sopra la mediana di riferimento. Livelli e obiettivi vengono registrati separatamente. Non sono usati per ottimizzare le uscite.

## Valutazione

Confrontare tre percorsi sulle medesime opportunità coperte dai dati.

- Griglia originale, ingresso al fixing successivo.
- Selezione AMT con ingresso allo stesso fixing. Isola l'effetto delle rinunce.
- Selezione AMT con ingresso M15. Misura l'effetto ulteriore del timing.

Stop percentuale del registro e controllo ai fixing, inclusa la prima rilevazione successiva a un ingresso anticipato. Inversione al fixing dopo il segnale opposto e scadenza dopo cinque sedute dal fixing di riferimento. Costi di spread e swap del progetto, carry sui giorni di esposizione fra fixing, nessun reinvestimento. Lo stress raddoppia spread e ricarico swap. Il test misura la modifica degli ingressi sul calendario della griglia, senza ricalcolare la pausa dopo stop o liberare posti per ulteriori idee.

Misura primaria, differenza in R netti fra esecuzione AMT e griglia per opportunità coperta, ponendo a zero le astensioni. Secondarie, differenza sulle sole idee confermate, curva ai fixing e drawdown. Intervalli percentili al 95% da 5.000 ricampionamenti appaiati per blocchi circolari di 20 e 60 fixing sulle date del segnale. Includere date vuote e tutte le coppie della stessa sera. Nessun ingresso in assenza di dati anche nel controllo prudenziale su tutte le 474 idee.

Per proporre una successiva verifica prospettica si richiedono copertura almeno del 90%, almeno 100 ingressi, entrambi gli intervalli primari interamente positivi, drawdown non peggiore e risultato netto positivo anche con spread e ricarico doppi. Le letture per scenario sono esplorative. Nessun esito cambia automaticamente la produzione.
