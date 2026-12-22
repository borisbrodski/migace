// What the command needs of Node. An old Node has to read this file, so it is written in the language of 2015.
var NEEDED = 22;

/** Why a version of Node cannot run MIG-Ace, in one sentence, or nothing. */
export function nodeProblem(version) {
    var major = parseInt(String(version).split('.')[0], 10);
    return major >= NEEDED ? undefined : 'MIG-Ace needs Node ' + NEEDED + ' or newer. This is Node ' + version + '.';
}
