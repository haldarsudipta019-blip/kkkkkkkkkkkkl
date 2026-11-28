import { initializeApp, getApps, getApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getStorage } from "firebase/storage";

export const firebaseConfig = {
  apiKey: "AIzaSyAa_JEvDH4vQI_JDYbNTgo1VJBizI0MnQc",
  authDomain: "phantomchathqx.firebaseapp.com",
  databaseURL: "https://phantomchathqx-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "phantomchathqx",
  storageBucket: "phantomchathqx.firebasestorage.app",
  messagingSenderId: "931472840351",
  appId: "1:931472840351:web:b5093d15a48ab0b0f1f4aa",
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const storage = getStorage(app);
