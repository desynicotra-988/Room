# ROOM – prototipo multiplayer

Questa è la prima base tecnica di ROOM: una web app mobile per due giocatori, con stanze tramite codice e aggiornamenti in tempo reale.

## Avvio in locale
1. Installa Node.js 20 o superiore.
2. Estrai la cartella.
3. Apri un terminale nella cartella del progetto.
4. Esegui:
   ```bash
   npm install
   npm start
   ```
5. Apri `http://localhost:3000`.

Per provare due giocatori sullo stesso computer, apri due finestre o schede del browser. Per collegare due telefoni sulla stessa rete Wi-Fi, apri l'indirizzo LAN del computer che esegue il server, ad esempio `http://192.168.1.20:3000`.

## Pubblicazione online
Il server usa Socket.IO e può essere pubblicato su un servizio che supporti applicazioni Node.js persistenti (ad esempio Render o Railway). Carica questi file in un repository Git e crea un servizio Web con:
- Build command: `npm install`
- Start command: `npm start`

Dopo la pubblicazione, condividi il link HTTPS con il secondo giocatore.

## Importante: stato del prototipo
Questa è una prima versione tecnica da provare, non ancora una versione definitiva del regolamento. Prima di usarla per partite con punteggi reali, occorre completare e testare alcune regole:
- asse alto/basso nelle scale;
- conteggio esatto delle aperture e delle carte calate quando si è già aperti;
- bonus di chiusura in mano (+100) e gestione completa dei fine-mano;
- verifica dei valori delle carte per tutti i ranghi e della soglia TUBO;
- ricostruzione e persistenza delle stanze se il server si riavvia;
- controllo più rigoroso della raccolta degli scarti e dei tris da sei carte.

Il server attuale conserva le stanze in memoria: se il processo si riavvia, le partite in corso si perdono. Non inserire dati personali.
