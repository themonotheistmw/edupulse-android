// Use a separate in-memory session to verify the target login without replacing the Admin.
async function issueSchoolAccount({firebase, config, db, issuer, schoolId, email, pin, record}) {
  const secondary = firebase.initializeApp(config, 'school-issue-' + Array.from(crypto.getRandomValues(new Uint32Array(3))).join('-'));
  try {
    const targetAuth = secondary.auth();
    await targetAuth.setPersistence(firebase.auth.Auth.Persistence.NONE);
    let credential;
    try {
      credential = await targetAuth.createUserWithEmailAndPassword(email, pin);
    } catch (error) {
      if (error.code !== 'auth/email-already-in-use') throw error;
      credential = await targetAuth.signInWithEmailAndPassword(email, pin);
    }
    const uid = credential.user.uid;
    const existing = (await secondary.database().ref('user_roles/' + uid).once('value')).val();
    if (existing) {
      if (existing.schoolId === schoolId && existing.role === record.role &&
          (record.role !== 'parent' || existing.studentId === record.studentId)) return 'Already active';
      throw Error('This login already has different access. Review its existing role.');
    }
    const proof = secondary.database().ref('school_login_proofs/' + uid);
    await proof.set({issuer, schoolId, email, time:firebase.database.ServerValue.TIMESTAMP});
    try {
      await db.ref('user_roles/' + uid).set({...record, schoolId, loginEmail:email,
        assignedAt:firebase.database.ServerValue.TIMESTAMP});
    } finally {
      await proof.remove().catch(() => {});
    }
    return 'Login ready';
  } finally {
    await secondary.delete();
  }
}
