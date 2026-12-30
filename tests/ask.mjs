// Real-life questions for the Ask helper, with typing mistakes. Run with: npm run test:ask
import { search } from '../src/data/ask.js'

const EXPECT = {
  'parent wants longer classes': 'Change the class length', 'change session duration': 'Change the class length',
  'how do i book a class': 'Book a class', 'i want to cancle tomorrow class': 'Move a class, change the trainer or cancel it', 'trainr availabilty': 'See when trainers are free',
  'where do i fill the report after class': 'Fill in a class report with feedback', 'how to send report to parent': 'Student report for parents', 'how to add new student': 'Add a student',
  'how to add a parent enquiry': 'Add an enquiry', 'request for trial': 'Free trials', 'where can i find ppt for the lesson': 'Find teaching files', 'assign task to someone': 'Give a task to someone',
  'who can see my todo': 'Who can read my to-dos and daily report?', 'cant login': 'Log in to WorkHub', 'i cant see sales page': 'A page or button is missing', 'what is this page': 'The Students page',
  'how to add new trainer': 'Add a person to the team', 'do i get whatsapp message': 'Alerts and notifications', 'when is my next class': 'See my classes', 'mark my free time': 'Fill in when I am free',
  'how to delete course': 'Delete a course', 'lead became paid what to do': 'Turn an enquiry into a student', 'apply for leave': 'Leave and salary', 'how many students do we have': 'Count students and classes',
  'plan instagram post': 'Plan posts', 'monthly target': 'Targets', 'price of robotics course': 'The Courses page', 'what is blocker?': 'What is a blocker?', 'order pizza': null, 'what is the weather': null, 'certificate for student': null,
}
const wrong = Object.entries(EXPECT).map(([q, want]) => [q, want, search(q, '/students').hit?.title ?? null]).filter(([, want, got]) => want !== got)
for (const [q, want, got] of wrong) console.log(`“${q}” gave ${got}, not ${want}`)
console.log(`Ask helper: ${Object.keys(EXPECT).length - wrong.length} of ${Object.keys(EXPECT).length} questions right.`)
process.exit(wrong.length ? 1 : 0)
