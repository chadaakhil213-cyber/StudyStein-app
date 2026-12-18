import { useEffect, useState } from 'react';
import { CheckCircle2, HelpCircle, RotateCcw, XCircle } from 'lucide-react';
import type { QuizQuestion } from '../types';

interface QuizPreviewProps {
  quiz: QuizQuestion[];
}

export function QuizPreview({ quiz }: QuizPreviewProps) {
  const [answers, setAnswers] = useState<Record<number, number>>({});

  useEffect(() => {
    setAnswers({});
  }, [quiz]);

  if (!quiz.length) return null;

  const answeredCount = Object.keys(answers).length;
  const correctCount = quiz.reduce(
    (sum, q, idx) => (answers[idx] === q.answerIndex ? sum + 1 : sum),
    0,
  );

  return (
    <div className="quiz-panel" aria-label="Knowledge check">
      <div className="quiz-header">
        <span className="field-label">
          <HelpCircle size={12} /> KNOWLEDGE CHECK ({quiz.length})
        </span>
        <div className="quiz-score-wrap">
          {answeredCount > 0 && (
            <span className="quiz-score">
              {correctCount}/{quiz.length} correct
            </span>
          )}
          {answeredCount > 0 && (
            <button
              type="button"
              className="quiz-reset-btn"
              onClick={() => setAnswers({})}
              aria-label="Reset knowledge check"
            >
              <RotateCcw size={12} /> Reset
            </button>
          )}
        </div>
      </div>

      <div className="quiz-list">
        {quiz.map((item, qIdx) => {
          const picked = answers[qIdx];
          const hasAnswered = picked !== undefined;
          const isCorrect = picked === item.answerIndex;

          return (
            <div className="quiz-item" key={`${item.question}-${qIdx}`}>
              <p className="quiz-question">
                <span>{qIdx + 1}.</span> {item.question}
              </p>
              <div className="quiz-choices">
                {item.choices.map((choice, cIdx) => {
                  const isPicked = picked === cIdx;
                  const isRightChoice = cIdx === item.answerIndex;
                  let stateClass = '';
                  if (hasAnswered) {
                    if (isRightChoice) stateClass = 'correct';
                    else if (isPicked) stateClass = 'incorrect';
                  }

                  return (
                    <button
                      key={`${qIdx}-${cIdx}`}
                      type="button"
                      className={`quiz-choice ${isPicked ? 'picked' : ''} ${stateClass}`}
                      onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: cIdx }))}
                    >
                      <span className="choice-letter">{String.fromCharCode(65 + cIdx)}</span>
                      <span className="choice-text">{choice}</span>
                      {hasAnswered && isRightChoice && (
                        <CheckCircle2 size={15} className="choice-icon" />
                      )}
                      {hasAnswered && isPicked && !isRightChoice && (
                        <XCircle size={15} className="choice-icon" />
                      )}
                    </button>
                  );
                })}
              </div>
              {hasAnswered && (
                <div className={`quiz-feedback ${isCorrect ? 'ok' : 'bad'}`}>
                  <b>{isCorrect ? 'Correct' : 'Not quite'}</b> — {item.explanation}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
