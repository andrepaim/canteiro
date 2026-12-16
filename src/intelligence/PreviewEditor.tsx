import { portal } from "../domain/portal.ts";
import type { ModuleProps } from "../domain/types.ts";
import type { ResultCard } from "../operator/types.ts";
import { CalendarForm } from "../planning/CalendarForm.tsx";
import { Modal } from "../ui/common.tsx";
import { WeeklyDraft } from "./Briefing.tsx";
import { EnquiryEditor } from "./Enquiry.tsx";
import { DiaryEditor } from "./Operations.tsx";
import { ScopeEditor } from "./ScopeReview.tsx";

// These are manual owner workflows. Use only a rehydrated date/task or the
// owner's original brief. Never parse a model answer into a command.
export function PreviewEditor(props: ModuleProps & { card: ResultCard; goal: string; close: () => void }) {
  const { card, goal, project, workspace, today, close } = props;
  switch (card.operation) {
    case "delayPreview": {
      const task = project.planning.tasks.find((t) => t.id === card.delay?.taskId);
      if (!task || !card.delay) return null;
      return <CalendarForm {...props} dialog={{ kind: "task", item: { ...task, end: card.delay.end } }} />;
    }
    case "diaryPreview":
      return card.diaryDate && <DiaryEditor {...props} initialDate={card.diaryDate} />;
    case "weeklyReport":
      return (
        <Modal title="Revisar mensagem semanal" close={close}>
          <WeeklyDraft report={portal(project, workspace.business)} today={today} expanded />
        </Modal>
      );
    case "scopePreview":
      return (
        <Modal title="Comparar pedido com o plano" close={close}>
          <ScopeEditor {...props} initial={goal} />
        </Modal>
      );
    case "enquiryPreview":
      return <EnquiryEditor {...props} initial={goal} />;
    default:
      return null;
  }
}
