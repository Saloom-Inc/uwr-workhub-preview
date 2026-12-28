// Starting points for a new project: the stages (epics) and first issues that kind of work always needs.
// Dates are spread evenly between the project's start and due dates; days is the length when no due date is given.
import { addDaysIso, today } from './dates'

export const PROJECT_TYPES = [
  { key: 'blank', name: 'Empty project', hint: 'Start with nothing and add your own issues.', days: 30, stages: [] },
  {
    key: 'research', name: 'Research', hint: 'A question to answer, with tests and a written result.', days: 90,
    stages: [
      ['Question and plan', ['Write the question and why it matters to UWR', 'Decide how we will know it worked', 'List the people, kits and budget needed']],
      ['Background study', ['Collect papers, products and past work on the topic', 'Write a one page summary of what is already known']],
      ['Build and test', ['Design the test or prototype', 'Build the first version', 'Run the tests and record every result']],
      ['Results', ['Compare the results with the question', 'Decide: continue, change or stop']],
      ['Share', ['Write the final report', 'Present it to the team', 'Decide what comes next: a course, a product, a paper or a patent']],
    ],
  },
  {
    key: 'patent', name: 'Patent', hint: 'From an idea to a filed application, with a patent agent.', days: 180,
    stages: [
      ['Capture the idea', ['Write what the invention does and what is new about it', 'Record the inventors, dates and first drawings', 'Agree who owns it, and keep it private until it is filed']],
      ['Check it is new', ['Search existing patents and products', 'Get a patent agent’s opinion', 'Decide: file, improve or stop']],
      ['Prepare the application', ['Finish the drawings and working prototype', 'Agent drafts the description and claims', 'Inventors review and approve the draft']],
      ['File', ['Sign the forms and approve the fees', 'File the application and save the number and date', 'Set a reminder to decide on other countries (ask the agent for the deadline)']],
      ['After filing', ['Answer the examiner’s questions', 'Add renewal dates to the calendar']],
    ],
  },
  {
    key: 'content', name: 'Content development', hint: 'A new course or a full set of materials, up to release.', days: 60,
    stages: [
      ['Plan', ['Agree the age group, level and learning goals', 'Write the session list', 'List the kits and software needed']],
      ['Create', ['Write the lesson plans', 'Make the slides and worksheets', 'Build and photograph the sample projects', 'Write the assessment']],
      ['Review', ['Head of training reviews everything', 'Fix the review comments']],
      ['Pilot', ['Teach it to one group', 'Collect trainer and student feedback', 'Improve the weak sessions']],
      ['Release', ['Save the final files in Drive', 'Train the trainers', 'Add the course to the Courses page']],
    ],
  },
]

export const taskCount = (type) => type.stages.reduce((n, [, t]) => n + t.length, 0)

/** The stages with a start and due date on every task. */
export function planFor(type, start, due) {
  const from = start || today()
  const to = due && due > from ? due : addDaysIso(from, type.days)
  const length = Math.round((new Date(to) - new Date(from)) / 86400000), total = taskCount(type)
  const at = (i) => addDaysIso(from, Math.round((i / total) * length))
  let i = 0
  return {
    start: from, due: to,
    stages: type.stages.map(([title, tasks]) => {
      const rows = tasks.map((t) => ({ title: t, start: at(i), due: at(++i) }))
      return { title, start: rows[0].start, due: rows[rows.length - 1].due, tasks: rows }
    }),
  }
}
