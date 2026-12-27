// Fake MCP server for isolated tests. No networking, broker, MIDI, Cubase, or filesystem writes.
import { createInterface } from 'node:readline';
const input = createInterface({ input: process.stdin });
input.on('line', line => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const mode = process.argv[2] || 'normal';
  if ((mode === 'exit-init' && message.method === 'initialize') || (mode === 'exit-call' && message.method === 'tools/call')) process.exit(7);
  if (mode === 'bad-json' && message.method === 'initialize') { process.stdout.write('not-json\n'); return; }
  if (mode === 'error-call' && message.method === 'tools/call') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: 'fake error' } }) + '\n'); return;
  }
  let result;
  if (message.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'fake', version: '1' } };
  else if (mode === 'diagnostics-fixture') {
    if (message.params?.name !== 'cubase_diagnostics' || JSON.stringify(message.params.arguments) !== JSON.stringify({ action: 'status' })) process.exit(9);
    result = { content: [{ type: 'text', text: JSON.stringify({ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', status: 'Ok', data: {
      status: { status: 'Ok', data: { cubase_running: true, window_title: 'Cubase Pro Проект - MCP-DRUM-TEST', midi_input_available: true,
        midi_output_available: true, driver_online: false, connection_state: 'driver_handshake_timeout', loopmidi_process_running: true,
        loopmidi_autostart_attempted: false, loopmidi_autostart_result: 'ready_existing', cubase_restart_required: false } },
      broker_release_id: 'montag-pulse-290f2c9-3c7c126c', midi_last_error: 'midiInOpen failed with MMRESULT 4.', paths: { secret: 'PRIVATE_FIXTURE' }
    } }) }] };
  } else if (mode === 'selected-send-parameters-fixture') {
    let data;
    const selection={kind:'selected_track',title:'SYNTHETIC_DRUM_01',unique_id:'fixture-track-id',runtime_id:22,driver_epoch:3,project_epoch:'fixture-epoch'};
    const fx={kind:'mixer_channel',title:'MONTAG_TEST_VRoom',unique_id:'fixture-fx-id',runtime_id:23,driver_epoch:3,project_epoch:'fixture-epoch'};
    if (message.params?.name === 'cubase_project' && message.params.arguments?.action === 'get')
      data={project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'fixture-epoch',driver:{state:{playing:false,recording:false}}};
    else if (message.params?.name === 'cubase_track' && message.params.arguments?.action === 'list')
      data={scope:'vst_mixer',truncated:false,bank_truncated:false,selected:selection,channels:[{...selection,kind:'mixer_channel'},fx]};
    else if (message.params?.name === 'cubase_direct' && message.params.arguments?.action === 'list' &&
      JSON.stringify(message.params.arguments) === JSON.stringify({action:'list',root:'selected_track',max_nodes:64,max_depth:2,max_parameters:8,include_parameters:true}))
      data={root:'selected_track',base_object_id:1,truncated:true,limits:{max_nodes:64,max_depth:2,max_parameters:8,include_parameters:true},
        truncation:{queued_nodes_unvisited:0,node_limit_children:0,depth_limit_children:1,nodes_with_truncated_parameters:0},
        nodes:[{object_id:1,parent_id:-1,depth:0,unique_id:'fixture-track-id',unique_name:'Channel',title:'SYNTHETIC_DRUM_01',parameter_total:40},
          {object_id:2,parent_id:1,depth:1,unique_name:'Sends',title:'Sends',parameter_total:6},
          {object_id:3,parent_id:2,depth:2,unique_name:'Slot',title:'1',parameter_total:5,parameters_truncated:false,
            parameters:[{tag:12,title:'Synthetic level',process_value:0,display_value:'-inf',units:'dB',plain_value:-100,value_type:'float',edit_locked:false},
              {tag:13,title:'Synthetic A'},{tag:14,title:'Synthetic B'},{tag:15,title:'Synthetic C'},{tag:16,title:'Synthetic D'}]}]};
    else process.exit(9);
    result={content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]};
  } else if (mode === 'selected-send-fixture') {
    let data;
    const selection = {kind:'selected_track', title:'SYNTHETIC_DRUM_01', unique_id:'fake-private-id', runtime_id:22, driver_epoch:3, project_epoch:'fake-epoch'};
    if (message.params?.name === 'cubase_project' && message.params.arguments?.action === 'get')
      data = {project_title:'Cubase Pro Проект - MCP-DRUM-TEST', project_epoch:'fake-epoch', driver:{state:{playing:false, recording:false}}};
    else if (message.params?.name === 'cubase_track' && message.params.arguments?.action === 'list')
      data = {scope:'vst_mixer', truncated:false, bank_truncated:false, selected:selection, channels:[{...selection, kind:'mixer_channel'}]};
    else if (message.params?.name === 'cubase_direct' && message.params.arguments?.action === 'list' && message.params.arguments?.root === 'selected_track')
      data = {root:'selected_track', base_object_id:1, truncated:false, limits:{max_nodes:128,max_depth:3,max_parameters:0,include_parameters:false},
        truncation:{queued_nodes_unvisited:0,node_limit_children:0,depth_limit_children:0,nodes_with_truncated_parameters:0},
        nodes:[{object_id:1,parent_id:-1,depth:0,unique_id:'fake-private-id',unique_name:'Channel',title:'SYNTHETIC_DRUM_01',parameter_total:1,parameters_omitted:true,parameters:[]},
          {object_id:2,parent_id:1,depth:1,unique_id:'private-child',unique_name:'Sends',title:'',parameter_total:0,parameters_omitted:true,parameters:[]}]};
    else process.exit(9);
    result = { content: [{ type:'text', text:JSON.stringify({status:'Ok',data}) }] };
  } else if (mode === 'live-fixture') {
    let data;
    if (message.params?.name === 'cubase_project' && message.params.arguments?.action === 'get')
      data = { project_title: 'Cubase Pro Проект - MCP-DRUM-TEST', project_epoch: 'fixture-epoch', driver: { state: { playing: false, recording: false } } };
    else if (message.params?.name === 'cubase_track' && message.params.arguments?.action === 'list')
      data = { scope: 'vst_mixer', available_channel_count: 2, truncated: false, bank_truncated: false, channels: [{ title: 'Stereo Out' }, { title: 'FAKE' }] };
    else process.exit(9);
    result = { content: [{ type: 'text', text: JSON.stringify({ status: 'Ok', data }) }] };
  } else result = { content: [{ type: 'text', text: JSON.stringify({ method: message.method, params: message.params }) }] };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
});
