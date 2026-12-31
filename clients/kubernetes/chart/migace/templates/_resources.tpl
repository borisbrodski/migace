{{/* The name of everything that this chart creates for a release. */}}
{{- define "migace.name" -}}
{{- printf "%s-migace" .Release.Name | trunc 52 | trimSuffix "-" }}
{{- end }}

{{/*
The name of the service account, the role and the role binding. With migace.start: job they are hooks, which Helm
creates and then forgets, and they have a name of their own: an object of the release with the same name could not
be installed next to one that a hook left, so a release that changes its way would stop.
*/}}
{{- define "migace.rightsName" -}}
{{- if eq (include "migace.start" .) "job" -}}
{{ include "migace.name" . }}-hook
{{- else -}}
{{ include "migace.name" . }}
{{- end -}}
{{- end }}

{{/*
Whether the phase start stops for a setup that the phase finish would refuse: the value migace.strictSetup.

- false, the default: it warns.
- true: it stops. With migace.start: job not on "helm install": the Job runs before the release, when no workload
  carries the label of the setup yet, so the check could only fail there.
- always: it stops on "helm install" with the Job too.
*/}}
{{- define "migace.strict" -}}
{{- $strict := toString (.Values.migace.strictSetup | default false) -}}
{{- if not (has $strict (list "true" "false" "always")) -}}
{{- fail (printf "migace.strictSetup is true, false or always, not %s" $strict) -}}
{{- end -}}
{{- $beforeTheWorkload := and (eq (include "migace.start" .) "job") .Release.IsInstall -}}
{{- if or (eq $strict "always") (and (eq $strict "true") (not $beforeTheWorkload)) }}yes{{ end -}}
{{- end }}

{{/*
Everything in one call, for a file of the chart of the application:

  {{ include "migace.resources" . }}
*/}}
{{- define "migace.resources" -}}
{{- $way := include "migace.start" . -}}
{{ include "migace.rbac" . }}
{{- if eq $way "job" }}
---
{{ include "migace.startJob" . }}
{{- end }}
{{- if and (ne $way "manual") (include "migace.rolling" .) }}
---
{{ include "migace.finishJob" . }}
{{- end }}
{{- end }}

{{/*
Who runs the phase start, the value migace.start:

- init-container, the default: an init container in every pod of the application. The pods are clones, and each may change the schema.
- manual: no object of the chart may change the schema. A host runs start and finish; the pods wait in an init container.
- job: a Job that Helm runs before it installs or upgrades the release.
*/}}
{{- define "migace.start" -}}
{{- $way := .Values.migace.start | default "init-container" -}}
{{- if not (has $way (list "init-container" "manual" "job")) -}}
{{- fail (printf "migace.start is init-container, manual or job, not %s" $way) -}}
{{- end -}}
{{- $way -}}
{{- end }}

{{/* Whether the project upgrades while the application runs: the value migace.rolling, true by default. Without it the script runs whole, and there is no phase finish. */}}
{{- define "migace.rolling" -}}
{{- if ne (toString .Values.migace.rolling) "false" }}yes{{ end -}}
{{- end }}

{{/*
Whether a run may install the schema into an empty database: the value migace.install.

- auto, the default: on "helm install", and not on "helm upgrade". An upgrade that is pointed at a wrong, empty database stops.
- always, never: for a release that is installed in another way than its name says.
*/}}
{{- define "migace.installs" -}}
{{- $install := .Values.migace.install | default "auto" -}}
{{- if not (has $install (list "auto" "always" "never")) -}}
{{- fail (printf "migace.install is auto, always or never, not %s" $install) -}}
{{- end -}}
{{- if or (eq $install "always") (and (eq $install "auto") .Release.IsInstall) }}yes{{ end -}}
{{- end }}

{{/*
A migration does not go through a pooler. The value database.pooler of the chart of the application says that the
application connects through one, at database.url. Then a container that migrates must have another address: the
check holds the server and the port of migace.database.url against those of database.url, and the rendering fails
when they are the same. A pod that only waits makes the start check, which is safe through a pooler, and is not held.
*/}}
{{- define "migace.direct" -}}
{{- $application := .Values.database | default dict -}}
{{- $own := (.Values.migace.database | default dict).url -}}
{{- if and (eq (toString $application.pooler) "true") $own -}}
{{- $through := required "database.url is the address of the application, which database.pooler says leads through a pooler: the chart holds migace.database.url against it" $application.url -}}
{{- $server := include "migace.server" $own -}}
{{- if eq $server (include "migace.server" $through) -}}
{{- fail (printf "database.pooler says that the application connects through a pooler, and migace.database.url leads to the same address (%s). A migration does not go through a pooler: it needs one session of its own on the server. Set migace.database.url to the address of PostgreSQL itself." $server) -}}
{{- end -}}
{{- end -}}
{{- end }}

{{/* The server and the port of a JDBC address, in small letters, with the port of PostgreSQL where the address names none. */}}
{{- define "migace.server" -}}
{{- $server := regexFind "//[^/?]*" (toString .) | trimPrefix "//" | lower -}}
{{- if regexMatch ":[0-9]+$" $server }}{{ $server }}{{ else }}{{ $server }}:5432{{ end -}}
{{- end }}

{{/*
The init containers of a pod of the application, for the pod template of every workload that uses the schema:

  spec:
    {{- with include "migace.serviceAccountName" . }}
    serviceAccountName: {{ . }}
    {{- end }}
    {{- with include "migace.initContainers" . }}
    initContainers:
      {{- . | nindent 6 }}
    {{- end }}

The pod needs a volume "tmp" at /tmp, as the Jobs of the chart have it. With migace.start: job there is no init container.
*/}}
{{- define "migace.initContainers" -}}
{{- $way := include "migace.start" . -}}
{{- if eq $way "init-container" -}}
- name: migace-start
  {{- include "migace.container" (dict "root" . "run" (ternary "start" "whole" (ne (include "migace.rolling" .) ""))) | nindent 2 }}
{{- else if eq $way "manual" -}}
- name: migace-wait
  {{- include "migace.container" (dict "root" . "run" "wait") | nindent 2 }}
{{- end -}}
{{- end }}

{{/* The service account of a pod of the application: that of the chart where its init container asks the cluster, and none otherwise. */}}
{{- define "migace.serviceAccountName" -}}
{{- if eq (include "migace.start" .) "init-container" }}{{ include "migace.rightsName" . }}{{ end -}}
{{- end }}

{{/*
The rights of the runner in a pod: a ServiceAccount, and a Role with "get" and "list" on pods, deployments and stateful sets,
in the namespace of the release and in every namespace of migace.namespaces. Nothing for the whole cluster, and nothing
of the database.

They are ordinary objects of the release, which "helm uninstall" removes: Helm creates them before a workload in any
case. Only with migace.start: job they are hooks, because the Job of start runs before the release and needs them;
Helm leaves a hook behind, and "kubectl delete serviceaccount,role,rolebinding <release>-migace-hook" removes them.
*/}}
{{- define "migace.rbac" -}}
{{- $hooks := eq (include "migace.start" .) "job" -}}
{{- $name := include "migace.rightsName" . -}}
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ $name }}
  namespace: {{ .Release.Namespace }}
  {{- if $hooks }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
  {{- end }}
{{- range prepend (.Values.migace.namespaces | default list) .Release.Namespace | uniq }}
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: {{ $name }}
  namespace: {{ . }}
  {{- if $hooks }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
  {{- end }}
rules:
  - apiGroups: [""]
    resources: ["pods"]
    verbs: ["get", "list"]
  - apiGroups: ["apps"]
    resources: ["deployments", "statefulsets"]
    verbs: ["get", "list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: {{ $name }}
  namespace: {{ . }}
  {{- if $hooks }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
  {{- end }}
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: {{ $name }}
subjects:
  - kind: ServiceAccount
    name: {{ $name }}
    namespace: {{ $.Release.Namespace }}
{{- end }}
{{- end }}

{{/* The annotations of what Helm creates before it installs or upgrades the release, in the order of the weight. */}}
{{- define "migace.beforeTheRelease" -}}
helm.sh/hook: pre-install,pre-upgrade
helm.sh/hook-weight: {{ . | quote }}
helm.sh/hook-delete-policy: before-hook-creation
{{- end }}

{{/*
The Job of the phase start. Helm runs it before it installs or upgrades the release and waits for its end: the first
new pod starts on a schema that has the start parts. Older pods go on meanwhile.
*/}}
{{- define "migace.startJob" -}}
apiVersion: batch/v1
kind: Job
metadata:
  name: {{ include "migace.name" . }}-start
  namespace: {{ .Release.Namespace }}
  annotations:
    {{- include "migace.beforeTheRelease" "0" | nindent 4 }}
spec:
  backoffLimit: 0
  template:
    {{- include "migace.pod" (dict "root" . "run" (ternary "start" "whole" (ne (include "migace.rolling" .) ""))) | nindent 4 }}
{{- end }}

{{/*
The phase finish, which nothing starts by itself: it is the point of no return, and an operator says when.

- Always there: a CronJob that never runs. "kubectl create job <name> --from=cronjob/<release>-migace-finish" starts the phase.
- With migace.finish.run: true, a Job that Helm runs after the upgrade of the release.

Either way the runner asks the cluster first, and stops while a pod of the setup runs an older migration script.
*/}}
{{- define "migace.finishJob" -}}
apiVersion: batch/v1
kind: CronJob
metadata:
  name: {{ include "migace.name" . }}-finish
  namespace: {{ .Release.Namespace }}
spec:
  # The 31st of February: the schedule of a CronJob that only serves as the form of a Job.
  schedule: "0 0 31 2 *"
  suspend: true
  concurrencyPolicy: Forbid
  jobTemplate:
    spec:
      backoffLimit: 0
      template:
        {{- include "migace.pod" (dict "root" . "run" "finish") | nindent 8 }}
{{- if (.Values.migace.finish | default dict).run }}
---
apiVersion: batch/v1
kind: Job
metadata:
  name: {{ include "migace.name" . }}-finish
  namespace: {{ .Release.Namespace }}
  annotations:
    helm.sh/hook: post-install,post-upgrade
    helm.sh/hook-weight: "0"
    helm.sh/hook-delete-policy: before-hook-creation
spec:
  backoffLimit: 0
  template:
    {{- include "migace.pod" (dict "root" . "run" "finish") | nindent 4 }}
{{- end }}
{{- end }}

{{/*
The pod of a Job: the runner of MIG-Ace as a program, with the migration script that the image holds.
It runs under the tightest rules of a cluster, those of OpenShift included: any user id and no root, no capability,
a root file system that is read only, and /tmp as the only place to write.
*/}}
{{- define "migace.pod" -}}
{{- $migace := .root.Values.migace -}}
metadata:
  labels:
    app.kubernetes.io/name: migace
    app.kubernetes.io/instance: {{ .root.Release.Name }}
    app.kubernetes.io/component: {{ ternary "start" .run (eq .run "whole") }}
spec:
  serviceAccountName: {{ include "migace.rightsName" .root }}
  restartPolicy: Never
  securityContext:
    runAsNonRoot: true
    seccompProfile:
      type: RuntimeDefault
  {{- with $migace.imagePullSecrets }}
  imagePullSecrets:
    {{- toYaml . | nindent 4 }}
  {{- end }}
  containers:
    - name: migace
      {{- include "migace.container" . | nindent 6 }}
  volumes:
    - name: tmp
      emptyDir: {}
{{- end }}

{{/*
The container with the runner, without its name. "run" says what it does:

- start, finish: one phase of a rolling upgrade.
- whole: the whole script, for a project without rolling upgrades.
- wait: nothing but the start check, again and again, until somebody has migrated. Its access is migace.wait: a user
  that may read the meta table and nothing else.
*/}}
{{- define "migace.container" -}}
{{- $migace := .root.Values.migace -}}
{{- $database := required "migace.database names the database: url, user and passwordSecret" $migace.database -}}
{{- $waits := eq .run "wait" -}}
{{- if not $waits -}}
{{- include "migace.direct" .root -}}
{{- end -}}
{{- $wait := $migace.wait | default dict -}}
{{- $secret := ternary ($wait.passwordSecret | default dict) ($database.passwordSecret | default dict) $waits -}}
image: {{ required "migace.image is the image with the runner and the migration script: the image of the application" $migace.image | quote }}
imagePullPolicy: {{ $migace.imagePullPolicy | default "IfNotPresent" }}
command:
  {{- toYaml ($migace.command | default (list "java" "-cp" "/app/lib/*" "org.openbrod.migace.Main")) | nindent 2 }}
args:
  - --url
  - {{ required "migace.database.url is the JDBC address of the database" $database.url | quote }}
  - --user
  {{- if $waits }}
  - {{ required "migace.wait.user is the user with which a pod waits for the migration: one that may read the meta table and nothing else" $wait.user | quote }}
  {{- else }}
  - {{ required "migace.database.user is the user that runs the migration" $database.user | quote }}
  {{- end }}
  {{- with $database.schema }}
  - --schema
  - {{ . | quote }}
  {{- end }}
  {{- if $waits }}
  - --wait
  {{- with $wait.timeout }}
  - --wait-timeout
  - {{ . | quote }}
  {{- end }}
  {{- else }}
  {{- if ne .run "whole" }}
  - --phase
  - {{ .run }}
  {{- with $migace.namespaces }}
  - --namespaces
  - {{ join "," . | quote }}
  {{- end }}
  {{- end }}
  {{- if and (eq .run "finish") (eq (toString $migace.clusterCheck) "false") }}
  - --no-cluster-check
  {{- end }}
  {{- if and (eq .run "start") (include "migace.strict" .root) }}
  - --strict-setup
  {{- end }}
  {{- if and (ne .run "finish") (include "migace.installs" .root) }}
  - --install
  {{- end }}
  {{- end }}
  - --packed
env:
  - name: MIGACE_PASSWORD
    valueFrom:
      secretKeyRef:
        {{- if $waits }}
        name: {{ required "migace.wait.passwordSecret.name is the Secret with the password of the user that waits" $secret.name | quote }}
        {{- else }}
        name: {{ required "migace.database.passwordSecret.name is the Secret with the password of the database" $secret.name | quote }}
        {{- end }}
        key: {{ $secret.key | default "password" | quote }}
securityContext:
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities:
    drop: ["ALL"]
{{- with $migace.resources }}
resources:
  {{- toYaml . | nindent 2 }}
{{- end }}
volumeMounts:
  - name: tmp
    mountPath: /tmp
{{- end }}
