import {importData,overview,db} from '../server/store.mjs';
import {importKnowledge} from '../server/knowledge.mjs';
await importData(); console.log(JSON.stringify({...overview(),knowledge:importKnowledge()},null,2)); db.close();
