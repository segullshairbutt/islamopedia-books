// The connection of the billing page to Firebase.
import { isLocal } from "./logic.js";

const SDK = "https://www.gstatic.com/firebasejs/12.6.0";

let firebasePromise;

export function getFirebase() {
    firebasePromise ??= loadFirebase();
    return firebasePromise;
}

async function loadFirebase() {
    const [app, auth, store, config] = await Promise.all([
        import(`${SDK}/firebase-app.js`),
        import(`${SDK}/firebase-auth.js`),
        import(`${SDK}/firebase-firestore.js`),
        loadConfig(),
    ]);
    const instance = app.initializeApp(config);
    const authentication = auth.getAuth(instance);
    const db = store.getFirestore(instance);
    if (isLocal(location.hostname)) {
        auth.connectAuthEmulator(authentication, "http://127.0.0.1:9099", { disableWarnings: true });
        store.connectFirestoreEmulator(db, "127.0.0.1", 8080);
    }
    return { auth, store, authentication, db };
}

// Firebase Hosting serves the configuration of its own project. A local
// page always uses the emulators, so it can never touch real requests.
async function loadConfig() {
    if (isLocal(location.hostname)) return { projectId: "demo-islamopedia-books", apiKey: "emulator" };
    const response = await fetch("/__/firebase/init.json");
    if (!response.ok) throw new Error("The Firebase configuration is not available.");
    return response.json();
}
