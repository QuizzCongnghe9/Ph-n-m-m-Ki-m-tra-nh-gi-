# Security Specification — EduExam Firestore Rules

## 1. Data Invariants
1. A `StudentProfile` document at `/students/{studentId}` may only be created or read by its owner (`request.auth.uid == studentId`) or an administrator (`isAdmin()`). Students cannot self-assign `role: "teacher"`.
2. An `Exam` document at `/exams/{examId}` requires a verified signed-in creator (`authorId == request.auth.uid`), valid bounded string lengths, and `sections` bounded to `<= 10` sections. Only `authorId` or `isAdmin()` may update or delete an exam. Listed exams are restricted to `isPublished == true || resource.data.authorId == request.auth.uid || isAdmin()`.
3. A `Submission` document at `/submissions/{submissionId}` requires `studentUid == request.auth.uid`, valid bounded scores (`>= 0 && <= 10`), and initial `status == "submitted"`. Students cannot tamper with scores after submission; only `isAdmin()` may update `essayScore`, `teacherFeedback`, and transition `status` to `"graded"`. Once `status == "graded"`, only `isAdmin()` can modify the record.
4. All document IDs must pass `isValidId(id)` (`<= 128` chars, `^[a-zA-Z0-9_-]+$`).
5. All writes require `request.auth.token.email_verified == true`.
6. All creation timestamps (`createdAt`, `submittedAt`) and `updatedAt` must equal `request.time`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. Unauthenticated read/write to `/exams/exam1` -> `PERMISSION_DENIED`
2. Student creating `/students/otherUid` -> `PERMISSION_DENIED`
3. Student self-assigning `role: "teacher"` on `/students/{uid}` -> `PERMISSION_DENIED`
4. Student adding ghost field `isAdmin: true` to `/students/{uid}` -> `PERMISSION_DENIED`
5. Spoofed unverified email (`email_verified: false`) attempting admin read/write -> `PERMISSION_DENIED`
6. Oversized document ID (`> 128` chars) on `/exams/{badId}` -> `PERMISSION_DENIED`
7. Creating `/exams/{id}` with `authorId != request.auth.uid` -> `PERMISSION_DENIED`
8. Non-owner student updating/deleting another user's `/exams/{id}` -> `PERMISSION_DENIED`
9. Student creating `/submissions/{id}` with `status: "graded"` directly -> `PERMISSION_DENIED`
10. Student modifying `autoTotalScore` on `/submissions/{id}` after submission -> `PERMISSION_DENIED`
11. Student reading another student's `/submissions/{otherId}` -> `PERMISSION_DENIED`
12. Client forging past/future `submittedAt` timestamp instead of `request.time` -> `PERMISSION_DENIED`
