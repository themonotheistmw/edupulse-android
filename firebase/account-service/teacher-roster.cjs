'use strict';
const {teacherRoster}=require('./migration-preview.js');
const {isDeepStrictEqual}=require('node:util');
// Read the canonical *current* student inside the transaction, not the event payload.
// Out-of-order deliveries cannot overwrite a newer roster projection.
async function syncTeacherRoster(schoolRef,studentId){
 await schoolRef.get();
 const result=await schoolRef.transaction(school=>{
   if(!school)return null;
   if(school.teacherRosterEnabled!==true)return undefined;
   const student=school.students?.[studentId];
   const current=school.teacherRoster?.[studentId]??null;
   const projected=student?teacherRoster({[studentId]:student})[studentId]:null;
   if(isDeepStrictEqual(current,projected))return undefined;
   const roster={...(school.teacherRoster||{})};
   if(projected)roster[studentId]=projected;else delete roster[studentId];
   return {...school,teacherRoster:roster};
 },undefined,false);
 return result.committed;
}
module.exports={syncTeacherRoster};
