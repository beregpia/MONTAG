// MONTAG MIDI Remote probe. ES5, no bindings to Cubase project or transport.
// Uses exactly one input CC and replies on one output CC; no notes are sent.
'use strict';
var api = require('midiremote_api_v1');
var driver = api.makeDeviceDriver('MONTAG', 'Probe', 'MONTAG');
var input = driver.mPorts.makeMidiInput('MONTAG probe input');
var output = driver.mPorts.makeMidiOutput('MONTAG probe output');
var detection = driver.makeDetectionUnit().detectPortPair(input, output);
detection.expectInputNameEquals('MONTAG To Cubase');
detection.expectOutputNameEquals('MONTAG From Cubase');
var ping = driver.mSurface.makeCustomValueVariable('MONTAG ping');
ping.mMidiBinding.setInputPort(input).setIsConsuming(true).bindToControlChange(15, 119);
ping.mOnProcessValueChange = function (device, value) {
    var num = Math.round(value * 127);
    if (num >= 1 && num <= 127) output.sendMidi(device, [0xBF, 118, num]);
};
// A mapping page is required for the device to activate; it has no host bindings.
driver.mMapping.makePage('MONTAG probe - no project controls');
