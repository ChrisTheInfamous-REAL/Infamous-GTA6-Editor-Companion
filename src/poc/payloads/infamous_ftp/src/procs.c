/* InfamousFTP addition (GPL-3.0): list and stop running payloads.
 * PSLIST reports processes whose name ends in ".elf"; PSKILL only stops those. */
#include <ctype.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#ifdef __linux__
#include <dirent.h>
#else
#include <sys/sysctl.h>
#endif

#include "cmd.h"

static int
is_payload(const char* name) {
  size_t len = strlen(name);
  if(len < 5 || strcasecmp(name + len - 4, ".elf")) {
    return 0;
  }
  for(size_t i=0; i<len; i++) {
    if(!isprint((unsigned char)name[i])) return 0;
  }
  return 1;
}

/* Calls visit() for each payload process. */
static int
each_payload(void (*visit)(int pid, const char* name, void* ctx), void* ctx) {
#ifdef __linux__
  DIR* dir = opendir("/proc");
  struct dirent* entry;
  if(!dir) return -1;
  while((entry=readdir(dir))) {
    char path[300], name[64] = {0};
    int pid = atoi(entry->d_name);
    FILE* file;
    if(pid <= 1) continue;
    snprintf(path, sizeof(path), "/proc/%d/comm", pid);
    if(!(file=fopen(path, "r"))) continue;
    if(fgets(name, sizeof(name), file)) {
      name[strcspn(name, "\n")] = 0;
      if(is_payload(name)) visit(pid, name, ctx);
    }
    fclose(file);
  }
  closedir(dir);
  return 0;
#else
  int mib[4] = {1, 14, 8, 0};
  size_t size = 0;
  uint8_t* buf;
  if(sysctl(mib, 4, 0, &size, 0, 0) || !(buf=malloc(size))) return -1;
  if(sysctl(mib, 4, buf, &size, 0, 0)) {
    free(buf);
    return -1;
  }
  for(uint8_t* ptr=buf; ptr+448<buf+size;) {
    int record = *(int*)ptr;
    int pid = *(pid_t*)&ptr[72];
    char name[64] = {0};
    if(record < 448 || ptr+record > buf+size) break;
    strncpy(name, (char*)&ptr[447], (size_t)(record-447) < sizeof(name)-1 ? (size_t)(record-447) : sizeof(name)-1);
    if(pid > 1 && is_payload(name)) visit(pid, name, ctx);
    ptr += record;
  }
  free(buf);
  return 0;
#endif
}

static void
send_process(int pid, const char* name, void* ctx) {
  ftp_active_printf((ftp_env_t*)ctx, " %d %s\r\n", pid, name);
}

int
ftp_cmd_PSLIST(ftp_env_t* env, const char* arg) {
  ftp_active_printf(env, "211-Payloads\r\n");
  each_payload(send_process, env);
  return ftp_active_printf(env, "211 End\r\n");
}

typedef struct { int pid; int found; } match_t;

static void
match_process(int pid, const char* name, void* ctx) {
  match_t* match = ctx;
  if(pid == match->pid) match->found = 1;
}

int
ftp_cmd_PSKILL(ftp_env_t* env, const char* arg) {
  match_t match = {atoi(arg), 0};
  if(match.pid <= 1 || match.pid == getpid() || each_payload(match_process, &match) || !match.found) {
    return ftp_active_printf(env, "550 Not a running payload\r\n");
  }
  if(kill(match.pid, SIGKILL)) {
    return ftp_active_printf(env, "550 Could not stop it\r\n");
  }
  return ftp_active_printf(env, "200 Stopped\r\n");
}
