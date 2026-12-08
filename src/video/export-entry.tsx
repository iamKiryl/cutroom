import { Composition, registerRoot, staticFile } from "remotion";
import { ProjectComposition } from "./ProjectPlayer";
import {
  type EditablePlan,
  frameDimensions,
  planDuration,
  projectVideo,
} from "./project-plan";

export const exportCompositionId = "ProjectVideo";

type ExportProps = { plan: EditablePlan; files: Record<string, string> };

function ExportComposition({ plan, files }: ExportProps) {
  const urls = Object.fromEntries(
    Object.entries(files).map(([id, file]) => [id, staticFile(file)]),
  );
  return <ProjectComposition plan={plan} urls={urls} />;
}

function Root() {
  return (
    <Composition
      id={exportCompositionId}
      component={ExportComposition}
      {...projectVideo}
      defaultProps={{ plan: { scenes: [] }, files: {} }}
      calculateMetadata={({ props }) => ({
        ...frameDimensions[props.plan.format ?? "9:16"],
        durationInFrames: Math.max(1, planDuration(props.plan)),
      })}
    />
  );
}

registerRoot(Root);
