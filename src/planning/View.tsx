import type { ModuleProps } from "../domain/types.ts";
import { Materials } from "./Materials.tsx";
import { Plan } from "./Plan.tsx";
import { Team } from "./Team.tsx";
import "./planning.css";

export function View(props: ModuleProps) {
  const key = props.project.id;
  switch (props.page) {
    case "plan":
    case "schedule":
      return <Plan {...props} key={key} />;
    case "team":
      return <Team {...props} key={key} />;
    case "materials":
      return <Materials {...props} key={key} />;
    default:
      return null;
  }
}
