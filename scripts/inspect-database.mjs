import {overview,db} from '../server/store.mjs';
import {knowledgeOverview} from '../server/knowledge.mjs';
console.log(JSON.stringify({...overview(),knowledge:knowledgeOverview()},null,2));db.close();
