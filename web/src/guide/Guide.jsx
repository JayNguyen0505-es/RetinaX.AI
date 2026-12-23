import { useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Printer } from "lucide-react";
import Navbar from "../landing/Navbar.jsx";
import { grades } from "../landing/Features.jsx";
import Viewer from "./Viewer.jsx";
import "./guide.css";

const criteria = [
  ["No abnormality.", "No marks, even if the detector made suggestions."],
  ["Microaneurysms only.", "All microaneurysms (MA)."],
  [
    "More than microaneurysms, less than severe NPDR.",
    "All haemorrhages (HE) and the best example each of hard exudates (EX) and soft exudates (SE), if present.",
  ],
  [
    "No proliferative signs, plus any one of the following: more than 20 intraretinal haemorrhages in each of 4 quadrants, definite venous beading in at least 2 quadrants, or prominent intraretinal microvascular abnormalities (IRMA) in at least 1 quadrant.",
    "IRMA and haemorrhages with quadrant counts. Check IRMA prominence yourself.",
  ],
  [
    "Neovascularisation or vitreous or preretinal haemorrhage.",
    "Neovascularisation (NV). If none is located, one supporting example each of IRMA, HE, SE, EX and MA where available.",
  ],
];
const shortcuts = [
  ["A", "Confirm the selected mark"],
  ["R", "Reject the selected mark"],
  ["1–6", "Choose MA, HE, EX, SE, IRMA or NV, in that order"],
  ["N", "Go to the next unreviewed mark"],
  ["H", "Hide or show marks"],
  ["Z", "Undo the last edit"],
  ["Shift+Z", "Redo an edit"],
  ["Esc", "Close the popover or cancel adding a mark"],
  ["?", "Show shortcut help"],
];
const limits =
  "This software does not assess venous beading or vitreous/preretinal haemorrhage.";
const chapters = [
  [
    "start",
    "Start",
    <>
      <p className="section-lead">
        Use one retina-centred colour fundus photograph. Create a separate case
        for each eye.
      </p>
      <ol>
        {[
          [
            "New case",
            "Sign in, open My cases and choose New case. Enter the patient code.",
          ],
          [
            "Choose the eye and upload",
            "Select left or right. Check the photograph matches the eye before you upload it.",
          ],
          [
            "Read the result",
            "Compare the suggested grade and marks with your examination. Record your own assessment.",
          ],
        ].map(([title, text]) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </>,
  ],
  ["reading", "Reading the result", <Viewer />],
  [
    "grades",
    "How the grade is defined",
    <>
      <p>
        The International Clinical Diabetic Retinopathy (ICDR) scale has five
        grades. NPDR means non-proliferative diabetic retinopathy.
      </p>
      <table className="book-grades">
        <thead>
          <tr>
            <th>ICDR</th>
            <th>Definition</th>
            <th>Key findings view</th>
          </tr>
        </thead>
        <tbody>
          {criteria.map(([definition, marks], i) => (
            <tr key={i}>
              <th scope="row">
                {i} · {grades[i]}
              </th>
              <td>{definition}</td>
              <td>{marks}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>{limits} Marks you add stay visible in Key findings.</p>
    </>,
  ],
  [
    "marks",
    "Reviewing marks",
    <>
      <p>
        Select a mark on the case photograph. Confirm it, reject it or change
        its type. To add a missing mark, choose Add lesion, select the type and
        click the location. Use Undo to reverse an edit.
      </p>
      <table>
        <thead>
          <tr>
            <th>Shortcut</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {shortcuts.map(([keys, action]) => (
            <tr key={keys}>
              <th scope="row">
                <kbd>{keys}</kbd>
              </th>
              <td>{action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>,
  ],
  [
    "disagreement",
    "Why marks and grade can disagree",
    <>
      <p>
        A grading model estimates severity from the photograph. A separate
        lesion detector proposes marks. The rule counts provide a cross-check.
        They do not explain how the model arrived at the grade.
      </p>
      <h3>Example · One rejected haemorrhage</h3>
      <p>
        For the haemorrhage part of the 4-2-1 rule, each quadrant needs more
        than 20. Rejecting one mark in the last quadrant changes that check.
      </p>
      <table>
        <thead>
          <tr>
            <th>Review</th>
            <th>HE counts by quadrant</th>
            <th>HE threshold</th>
            <th>AI grade</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Before</th>
            <td>24, 22, 23, 21</td>
            <td>Met</td>
            <td>3</td>
          </tr>
          <tr>
            <th>After</th>
            <td>24, 22, 23, 20</td>
            <td>Below</td>
            <td>3</td>
          </tr>
        </tbody>
      </table>
      <p>
        The AI grade stays the same. Examine the image for other criteria before
        deciding on your grade.
      </p>
    </>,
  ],
  [
    "assessment",
    "Recording your assessment",
    <>
      <h3>When you agree</h3>
      <p>Choose Agree to record your assessment in one click.</p>
      <h3>When you disagree</h3>
      <p>
        Select the corrected ICDR grade, write a reason based on your findings
        and save. Your assessment is recorded separately. The AI grade is never
        overwritten.
      </p>
    </>,
  ],
  [
    "limits",
    "Limits",
    <>
      <p>
        RetinaX.ai is a research prototype, not a medical device. It can miss
        lesions or mark normal structures. A grade of 0 cannot rule out disease.
      </p>
      <h3>What to check yourself</h3>
      <p>
        {limits} Review the whole photograph, including regions without marks.
      </p>
      <h3>When the image is unclear</h3>
      <p>
        Rely on your own examination for clinical decisions. If image quality is
        poor, the field is incomplete or the result conflicts with your
        findings, obtain a better view before grading.
      </p>
    </>,
  ],
];
export default function Guide(props) {
  const location = useLocation(),
    navigate = useNavigate();
  const current = Math.max(
    0,
    chapters.findIndex(([id]) => location.hash === "#" + id),
  );
  const main = useRef(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    main.current.focus({ preventScroll: true });
  }, [location]);
  return (
    <div className="rx-landing rx-book">
      <Navbar {...props} />
      <div className="book-layout">
        <aside>
          <h2>RetinaX.ai guide</h2>
          <select
            aria-label="Chapter"
            value={chapters[current][0]}
            onChange={(e) => navigate("#" + e.target.value)}
          >
            {chapters.map(([id, title], i) => (
              <option key={id} value={id}>
                {i + 1}. {title}
              </option>
            ))}
          </select>
          <nav aria-label="Chapters">
            {chapters.map(([id, title], i) => (
              <Link
                key={id}
                aria-current={current === i ? "page" : undefined}
                to={"#" + id}
              >
                <small>0{i + 1}</small>
                {title}
              </Link>
            ))}
          </nav>
          <button onClick={() => window.print()}>
            <Printer size={17} />
            Print guide
          </button>
        </aside>
        <main ref={main} tabIndex={-1}>
          {chapters.map(([id, title, content], i) => (
            <article
              id={id}
              key={id}
              className={current === i ? "current" : ""}
            >
              <span className="eyebrow">
                RetinaX.ai guide　 /　 0{i + 1} of 07
              </span>
              <h1>{title}</h1>
              {content}
            </article>
          ))}
          <div className="book-pager">
            {current > 0 && (
              <Link to={"#" + chapters[current - 1][0]}>
                <ArrowLeft size={18} />
                Previous
              </Link>
            )}
            {current < chapters.length - 1 ? (
              <Link className="rx-primary" to={"#" + chapters[current + 1][0]}>
                Next <ArrowRight size={18} />
              </Link>
            ) : (
              <Link className="rx-primary" to="/">
                Home <ArrowRight size={18} />
              </Link>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
