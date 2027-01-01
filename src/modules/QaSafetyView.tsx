import React from 'react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';

interface QaSafetyViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function QaSafetyView({ data, uid, makerName, canHoApprove, sectorFilter, onRefresh }: QaSafetyViewProps) {
  return (
    <ModuleWorkbench
      module="qaqc"
      heading="QA/QC Lab Testing, Checklists & EHS Safety"
      description="Concrete cube strength (7-day/28-day), soil/steel/bitumen test logs, pour cards, snag lists, toolbox talks, and incident registers"
      subTypes={['Cube Test', 'Soil / Steel Test', 'Pour Card / Checklist', 'Snag List', 'EHS Safety', 'Incident / Near-Miss']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-qaqc-ehs"
      partyLabel="Lab / Safety Officer"
      unitPlaceholder="MPa / % / Workers"
    />
  );
}
