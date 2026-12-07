import {test} from "node:test";
import assert from "node:assert/strict";
import {displayTags,tagKey,workKey,noteText,makeReport,defaultProfile,artworkSchema} from "../lib/domain.ts";
import seed from "../lib/catalog-seed.json" with {type:"json"};
const artwork=artworkSchema.parse(seed[0]);

test("singular, plural and Chinese forms of a tag show once",()=>{
  assert.equal(tagKey("Paintings"),tagKey("Painting"));
  assert.deepEqual(displayTags(["绘画","Paintings","Painting"]),["Painting"]);
  assert.deepEqual(displayTags(["Paintings","Glass"],["绘画"]),["Glass"]);
});
test("two traces of the same collection work share one work key",()=>{
  const a=makeReport({artwork,assets:[],title:"",exhibition:"",note:"",profile:defaultProfile});
  const b=makeReport({artwork,assets:[],title:"",exhibition:"",note:"",profile:defaultProfile});
  const c=makeReport({artwork:null,assets:[],title:"x",exhibition:"",note:"",profile:defaultProfile});
  assert.equal(workKey(a),workKey(b));
  assert.notEqual(workKey(a),workKey(c));
});
test("old answer notes translate Trace's lines but keep the user's own words",()=>{
  assert.equal(noteText("这组照片对应《Wheat Field with Cypresses》吗？\n是这件作品"),"Do these photos show “Wheat Field with Cypresses”?\nYes, this work");
  assert.equal(noteText("我想重点练习这幅画的构图"),"我想重点练习这幅画的构图");
  assert.equal(noteText("讲解员说整体是投影"),"讲解员说整体是投影");
});
