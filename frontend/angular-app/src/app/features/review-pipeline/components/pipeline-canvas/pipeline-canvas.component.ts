import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { MaterialUiModule } from '../../../../shared/material-ui.module';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { FCanvasChangeEvent, FCanvasComponent, FCreateConnectionEvent, FFlowModule, FMoveNodesEvent } from '@foblex/flow';
import { PipelineEdge, PipelineNode, ViewportState } from '../../models/pipeline.models';

@Component({
  selector: 'app-pipeline-canvas',
  standalone: true,
  imports: [IconComponent, MaterialUiModule, FFlowModule],
  templateUrl: './pipeline-canvas.component.html',
  styleUrl: './pipeline-canvas.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PipelineCanvasComponent {
  @ViewChild(FCanvasComponent) private canvas?: FCanvasComponent;
  @Input({ required: true }) set nodes(value: PipelineNode[]) {
    this.viewNodes = value.map(node => ({ node, position: { x: node.x, y: node.y } }));
  }
  @Input({ required: true }) edges: PipelineEdge[] = [];
  @Input({ required: true }) set viewport(value: ViewportState) {
    this.position = { x: value.panX, y: value.panY };
    this.scale = value.zoom;
  }
  @Input() selectedNodeId: string | null = null;
  @Output() readonly nodeSelect = new EventEmitter<string | null>();
  @Output() readonly nodeDelete = new EventEmitter<string>();
  @Output() readonly nodeMoves = new EventEmitter<{ nodeId: string; x: number; y: number }[]>();
  @Output() readonly connection = new EventEmitter<{ sourceId: string; targetId: string }>();
  @Output() readonly viewportChange = new EventEmitter<ViewportState>();
  viewNodes: { node: PipelineNode; position: { x: number; y: number } }[] = [];
  private fitted = false;
  position = { x: 0, y: 0 };
  scale = 1;

  onNodesRendered(): void {
    if (this.fitted || !this.viewNodes.length) return;
    this.fitted = true;
    requestAnimationFrame(() => {
      if (this.viewNodes.length > 4) {
        // Keep step labels readable on entry. Fit view remains available for the entire graph.
        this.canvas?.resetScaleAndCenterGroupOrNode(this.viewNodes[1].node.id, false, true);
      } else {
        this.canvas?.fitToScreen({ x: 32, y: 32 }, false, true, 1);
      }
    });
  }

  fitViewport(): null {
    this.canvas?.fitToScreen({ x: 32, y: 32 }, true, true, 1);
    return null;
  }

  onMove(event: FMoveNodesEvent): void {
    this.nodeMoves.emit(event.nodes.map(item => ({ nodeId: item.id, x: item.position.x, y: item.position.y })));
  }

  onConnection(event: FCreateConnectionEvent): void {
    if (!event.targetId || !event.sourceId.endsWith(':out') || !event.targetId.endsWith(':in')) return;
    this.connection.emit({ sourceId: event.sourceId.slice(0, -4), targetId: event.targetId.slice(0, -3) });
  }

  onViewport(event: FCanvasChangeEvent): void {
    this.viewportChange.emit({ zoom: event.scale, panX: event.position.x, panY: event.position.y });
  }
}
