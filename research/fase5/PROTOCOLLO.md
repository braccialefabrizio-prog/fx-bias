# Fase 5 · Protocollo del primo confronto

Versione 1, 28 dicembre 2026. Base del progetto `cf5b021d87eca48f18de6773abf99e823bc34971`, modello `rates-v3.1-equilibrio`. Esperimento retrospettivo senza scritture sul sito, nel registro operativo o nei file di raccolta. I parametri sotto precedono la lettura del confronto.

## Domanda

Una conferma ottenuta da fattori valutari migliora la selezione a 5 sedute? Sulle serate in cui la griglia propone una coppia confrontiamo la decisione originale e un filtro che può confermarla oppure astenersi. Il filtro non può generare idee autonome né ribaltare il verso. Il registro di ciascuna variante evolve indipendentemente. Il numero di ingressi può quindi differire anche per pause, inversioni o segnali consecutivi.

## Regola primaria

1. Ricostruire ogni decisione tramite il motore del progetto. Ogni strategia deve aver superato i controlli in vigore quella sera, con esiti disponibili entro il fixing. Un voto per famiglia, media dei versi ammessi in ciascuna. Le famiglie sono tassi (compresi shock e dislocazione), prezzo (flussi e ritorno alla media) e COT. La media delle famiglie presenti è G.
2. Ordinare ogni sera le otto valute per rendimento governativo a due anni (proxy del carry), forza a 252 fixing contro EUR, convenienza relativa del REER BIS (log della media degli ultimi 120 livelli mensili disponibili divisa per l'ultimo livello, minimo 60 osservazioni). Per il REER usare la disponibilità archiviata con un ritardo minimo di 45 giorni dalla fine del mese, revisione nota alla data e anzianità massima di 120 giorni. Il REER non è una stima diretta della parità dei poteri d'acquisto.
3. Per ogni stile servono almeno quattro valute e entrambe le gambe. Usare il rango medio nei pareggi, espresso tra 0 e 1. Il segnale della coppia è rango base meno rango quotata. Servono almeno due stili. Un dato assente resta assente.
4. Per ciascuna coppia dare a ogni stile peso inversamente proporzionale a 1 più la somma delle correlazioni positive con gli altri stili presenti. Correlazioni dei segnali sulle precedenti 252 sedute, almeno 60 osservazioni comuni. Con storia insufficiente nessuna penalità. La media ponderata è S. La volatilità determina il rischio tramite il metodo del registro e viene esaminata anche come regime, senza un voto direzionale.
5. Previsione combinata F = (G + S) / 2. Confermare solo se F moltiplicata per il verso della selezione originale supera 0,5. Con consenso interno unanime questo richiede una conferma esterna positiva. La soglia è un'ipotesi fissa. Nessuna ottimizzazione in base ai risultati.

## Controlli

- Simulare anche ciascuno stile autonomamente, il solo bias dei tassi e la combinazione con pesi uniformi, sulle medesime opportunità della griglia. Questi confronti sono diagnostici. Un ulteriore controllo conserva la selezione con un limite di una nuova idea per valuta e verso nella stessa serata, a partire dal punteggio maggiore.
- Usare il registro originale. Entrata al fixing successivo, 5 sedute, stop a 1,5 range ai fixing, inversioni e pausa dopo stop, spread e swap stimati. Tenere separata la conferma AMT. Nessun dato esterno aggiuntivo.
- Per la concentrazione contare le gambe comuni con lo stesso verso fra posizioni simultanee. Per la sensibilità ai costi raddoppiare spread e ricarico a segnali fissi, mantenendo invariato il carry.
- I parametri di ricerca rimangono invariati. Avvio della griglia nel 2016, osservazione preliminare 2021–2023, verifica principale da gennaio 2024 fino all'ultima coorte con sei fixing successivi. Non utilizzare trade chiusi in anticipo appartenenti a coorti successive. Le nuove regole vengono valutate cronologicamente, ma lo storico era già disponibile e in parte utilizzato per sviluppare il motore. Solo i dati futuri sono una conferma indipendente.

## Criterio di decisione

Misura primaria, differenza nella media di R netti per idea tra filtro e selezione originale. Intervallo percentile al 95% da 5.000 ricampionamenti appaiati per blocchi circolari di 20 fixing sulle date di segnale, incluse le giornate vuote. Tenere insieme le 28 coppie. Sensibilità con blocchi di 60 sedute. Confrontare anche il risultato complessivo a rischio iniziale di 1R per idea, drawdown e frequenza. Calcolare separatamente l'intercetta rispetto ai fattori semplici come diagnostica del valore aggiunto.

Per considerare un ulteriore test prospettico occorrono intervalli interamente positivi con entrambi i blocchi, risultato netto cumulato positivo e almeno pari all'originale, drawdown non peggiore e almeno 100 idee filtrate nella verifica. Nessun esito autorizza un passaggio automatico in produzione.
