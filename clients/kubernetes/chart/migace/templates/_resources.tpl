{{/* The name of everything that this chart creates for a release. */}}
{{- define "migace.name" -}}
{{- printf "%s-migace" .Release.Name | trunc 52 | trimSuffix "-" }}
{{- end }}

{{/*
Everything in one call, for a file of the chart of the application:

  {{ include "migace.resources" . }}
*/}}
{{- define "migace.resources" -}}
{{ include "migace.rbac" . }}
---
{{ include "migace.startJob" . }}
---
{{ include "migace.finishJob" . }}
{{- end }}

{{/*
The rights of the two Jobs: a ServiceAccount, and a Role with "get" and "list" on pods, deployments and stateful sets,
in the namespace of the release and in every namespace of migace.namespaces. Nothing for the whole cluster.
They are created before the Job of start, which runs before the release is installed.
*/}}
{{- define "migace.rbac" -}}
apiVersion: v1
kind: ServiceAccount
metadata:
  name: {{ include "migace.name" . }}
  namespace: {{ .Release.Namespace }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
{{- range prepend (.Values.migace.namespaces | default list) .Release.Namespace | uniq }}
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: {{ include "migace.name" $ }}
  namespace: {{ . }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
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
  name: {{ include "migace.name" $ }}
  namespace: {{ . }}
  annotations:
    {{- include "migace.beforeTheRelease" "-10" | nindent 4 }}
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: {{ include "migace.name" $ }}
subjects:
  - kind: ServiceAccount
    name: {{ include "migace.name" $ }}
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
    {{- include "migace.pod" (dict "root" . "phase" "start") | nindent 4 }}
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
        {{- include "migace.pod" (dict "root" . "phase" "finish") | nindent 8 }}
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
    {{- include "migace.pod" (dict "root" . "phase" "finish") | nindent 4 }}
{{- end }}
{{- end }}

{{/*
The pod of a Job: the runner of MIG-Ace as a program, with the migration script that the image holds.
It runs under the tightest rules of a cluster, those of OpenShift included: any user id and no root, no capability,
a root file system that is read only, and /tmp as the only place to write.
*/}}
{{- define "migace.pod" -}}
{{- $migace := .root.Values.migace -}}
{{- $database := required "migace.database names the database: url, user and passwordSecret" $migace.database -}}
metadata:
  labels:
    app.kubernetes.io/name: migace
    app.kubernetes.io/instance: {{ .root.Release.Name }}
    app.kubernetes.io/component: {{ .phase }}
spec:
  serviceAccountName: {{ include "migace.name" .root }}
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
      image: {{ required "migace.image is the image with the runner and the migration script: the image of the application" $migace.image | quote }}
      imagePullPolicy: {{ $migace.imagePullPolicy | default "IfNotPresent" }}
      command:
        {{- toYaml ($migace.command | default (list "java" "-cp" "/app/lib/*" "org.openbrod.migace.Main")) | nindent 8 }}
      args:
        - --url
        - {{ required "migace.database.url is the JDBC address of the database" $database.url | quote }}
        - --user
        - {{ required "migace.database.user is the user that runs the migration" $database.user | quote }}
        {{- with $database.schema }}
        - --schema
        - {{ . | quote }}
        {{- end }}
        - --phase
        - {{ .phase }}
        {{- with $migace.namespaces }}
        - --namespaces
        - {{ join "," . | quote }}
        {{- end }}
        {{- if and (eq .phase "finish") (eq (toString $migace.clusterCheck) "false") }}
        - --no-cluster-check
        {{- end }}
        {{- if and (eq .phase "start") $migace.strictSetup }}
        - --strict-setup
        {{- end }}
        - --packed
      env:
        - name: MIGACE_PASSWORD
          valueFrom:
            secretKeyRef:
              name: {{ required "migace.database.passwordSecret.name is the Secret with the password of the database" ($database.passwordSecret | default dict).name | quote }}
              key: {{ ($database.passwordSecret | default dict).key | default "password" | quote }}
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities:
          drop: ["ALL"]
      {{- with $migace.resources }}
      resources:
        {{- toYaml . | nindent 8 }}
      {{- end }}
      volumeMounts:
        - name: tmp
          mountPath: /tmp
  volumes:
    - name: tmp
      emptyDir: {}
{{- end }}
